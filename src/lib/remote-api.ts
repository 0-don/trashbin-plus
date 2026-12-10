import { i18n } from "../components/providers/providers";
import { useTrashbinStore } from "../store/trashbin-store";

const currentTrack = () => Spicetify.Player.data?.item;

const commands: Record<string, () => unknown> = {
  next: () => Spicetify.Player.next(),
  previous: () => Spicetify.Player.back(),
  "play-pause": () => Spicetify.Player.togglePlay(),
  "like-song": () => Spicetify.Player.toggleHeart(),
  "volume-up": () =>
    Spicetify.Player.setVolume(Math.min(1, Spicetify.Player.getVolume() + 0.1)),
  "volume-down": () =>
    Spicetify.Player.setVolume(Math.max(0, Spicetify.Player.getVolume() - 0.1)),
  "trash-song": () => {
    const uri = currentTrack()?.uri;
    if (uri) useTrashbinStore.getState().toggleSongTrash(uri);
  },
  "trash-artist": () => {
    const uri = currentTrack()?.artists?.[0]?.uri;
    if (uri) useTrashbinStore.getState().toggleArtistTrash(uri);
  },
  "toggle-trashbin": () => {
    const enabled = !useTrashbinStore.getState().trashbinEnabled;
    useTrashbinStore.getState().setTrashbinEnabled(enabled);
    Spicetify.showNotification(
      i18n.t(enabled ? "MESSAGE_TRASHBIN_ENABLED" : "MESSAGE_TRASHBIN_DISABLED"),
    );
  },
};

type TrashData = { songs: Record<string, boolean>; artists: Record<string, boolean> };

// the same {songs, artists} shape that Copy and Export in settings produce
const asUriMap = (value: unknown, prefix: string): Record<string, boolean> => {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(
    Object.keys(value)
      .filter((uri) => uri.startsWith(prefix))
      .map((uri) => [uri, true]),
  );
};

export const remoteApi = {
  commands,
  exportData: (): TrashData => useTrashbinStore.getState().exportData(),
  importData: async (
    data: unknown,
    options: { merge?: boolean } = {},
  ): Promise<{ songs: number; artists: number }> => {
    const input = data && typeof data === "object" ? data : {};
    const incoming = {
      songs: asUriMap("songs" in input ? input.songs : undefined, "spotify:track:"),
      artists: asUriMap("artists" in input ? input.artists : undefined, "spotify:artist:"),
    };
    const current = useTrashbinStore.getState().exportData();
    const next = options.merge
      ? {
          songs: { ...current.songs, ...incoming.songs },
          artists: { ...current.artists, ...incoming.artists },
        }
      : incoming;
    await useTrashbinStore.getState().importTrashData(next.songs, next.artists);
    return {
      songs: Object.keys(next.songs).length,
      artists: Object.keys(next.artists).length,
    };
  },
  run: (name: string) => {
    const command = commands[name];
    if (!command) {
      throw new Error(
        `Unknown command "${name}". Available: ${Object.keys(commands).join(", ")}`,
      );
    }
    return command();
  },
};

export const registerRemoteApi = () => {
  window.trashbinPlus = remoteApi;
};
