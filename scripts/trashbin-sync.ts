// bun scripts/trashbin-sync.ts [file] [--force]
// Syncs the Trashbin+ trash lists between the running Spotify (CDP port 9225) and a JSON file.
// The side with more songs plus artists wins and overwrites the other; the losing side is kept as a dated backup first.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { dirname, join } from "path";

type TrashData = { songs: Record<string, boolean>; artists: Record<string, boolean> };

const CDP = "http://127.0.0.1:9225";
const MIN_HOURS_BETWEEN_SYNCS = 20;
const KEEP_BACKUPS = 14;

const args = process.argv.slice(2);
const force = args.includes("--force");
const file = args.find((a) => !a.startsWith("--")) ?? join(import.meta.dir, "..", "trashbin.json");
const backupDir = join(dirname(file), "trashbin-backups");
const stampFile = join(backupDir, ".last-sync");

const size = (d: TrashData) => Object.keys(d.songs).length + Object.keys(d.artists).length;
const log = (msg: string) => console.log(`[trashbin-sync] ${msg}`);

function readFile(): TrashData | null {
  if (!existsSync(file)) return null;
  const parsed = JSON.parse(readFileSync(file, "utf8"));
  return { songs: parsed.songs ?? {}, artists: parsed.artists ?? {} };
}

function backup(name: string, data: TrashData) {
  mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  writeFileSync(join(backupDir, `${stamp}-${name}.json`), JSON.stringify(data));
  const old = readdirSync(backupDir).filter((f) => f.endsWith(".json")).sort();
  for (const f of old.slice(0, Math.max(0, old.length - KEEP_BACKUPS))) rmSync(join(backupDir, f));
}

async function spotifyPage(): Promise<WebSocket | null> {
  try {
    const targets = await (await fetch(`${CDP}/json`)).json();
    const page = targets.find((t: { type: string; url: string }) => t.type === "page" && t.url.includes("xpui"));
    if (!page) return null;
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    return ws;
  } catch {
    return null;
  }
}

let seq = 0;
function evaluate<T>(ws: WebSocket, expression: string): Promise<T> {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const onMessage = (e: MessageEvent) => {
      const msg = JSON.parse(String(e.data));
      if (msg.id !== id) return;
      ws.removeEventListener("message", onMessage);
      const result = msg.result;
      if (result?.exceptionDetails) reject(new Error(result.exceptionDetails.exception?.description ?? "evaluation failed"));
      else resolve(result?.result?.value);
    };
    ws.addEventListener("message", onMessage);
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  });
}

if (!force && existsSync(stampFile)) {
  const hours = (Date.now() - Number(readFileSync(stampFile, "utf8"))) / 3_600_000;
  if (hours < MIN_HOURS_BETWEEN_SYNCS) process.exit(0);
}

const ws = await spotifyPage();
if (!ws) {
  log("Spotify is not running with remote debugging on 9225, trying again next run");
  process.exit(0);
}

const ready = await evaluate<boolean>(ws, "typeof window.trashbinPlus?.exportData === 'function'");
if (!ready) {
  log("Trashbin+ is not loaded in Spotify (or older than 1.1.29), trying again next run");
  ws.close();
  process.exit(0);
}

const spotify = await evaluate<TrashData>(ws, "trashbinPlus.exportData()");
const stored = readFile();
const spotifySize = size(spotify);
const fileSize = stored ? size(stored) : -1;

if (!stored || spotifySize > fileSize) {
  if (stored) backup("file", stored);
  writeFileSync(file, JSON.stringify(spotify));
  log(`Spotify wins (${spotifySize} vs ${Math.max(fileSize, 0)}), wrote ${file}`);
} else if (fileSize > spotifySize) {
  backup("spotify", spotify);
  const result = await evaluate<{ songs: number; artists: number }>(ws, `trashbinPlus.importData(${JSON.stringify(stored)})`);
  log(`file wins (${fileSize} vs ${spotifySize}), imported ${result.songs} songs and ${result.artists} artists into Spotify`);
} else {
  log(`both sides hold ${spotifySize} items, nothing to do`);
}

ws.close();
mkdirSync(backupDir, { recursive: true });
writeFileSync(stampFile, String(Date.now()));
