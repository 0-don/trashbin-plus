# ai: AI music detector for trashbin+

Collects AI and human songs in Spotify preview format, fine tunes an AudioSet pretrained EfficientAT MobileNet on log mel spectrograms, and reports catch rates per generator. Whenever a generator ships a new version, collect samples, retrain, compare.

## Layout

```
sync.py              HF push/pull/status (private dataset 0don/trashbin-ai-eval-data)
collect/datasets.py  HF datasets + data/gapraw/<source>/ folders -> preview clips, eval/train manifests
collect/spotify.ts   real Spotify previews through the Spotify client's CDP port 9225
train/detector.py    model, data loading, training loop, per-source eval table
train/export.py      ONNX export, mel frontend inside the graph: input waveform [N, 320000] @ 32kHz
train/probe.py       score any ad hoc manifest (a new generator before it joins training)
train/runpod.py      one command: pod pulls from HF, trains, pushes results, terminates itself
data/                gitignored, mirrored to HF (never commit audio, the repo is public)
```

Secrets are in `ai/.env` (gitignored, loaded with override). `RUNPOD_API_KEY` is account pianosleight@gmail.com, key "trashbin-ai-train". `HF_TOKEN` is the 0don write token. The shell exports older keys for other accounts, so `.env` must win.

## New generator release loop

1. Put originals in `data/gapraw/<source>/` with `manifest.jsonl` (`{"file": "gapraw/<source>/x.mp3", ...}`, paths relative to `data/`), or add a loader to `collect/datasets.py`.
2. `uv run collect/datasets.py --only <source>` (eval) and `uv run collect/datasets.py --split train --n 600 --only <source>`.
3. `uv run sync.py push`, then `uv run sync.py status` must show 0 missing.
4. Commit and push the code. The pod clones GitHub main.
5. `uv run train/runpod.py v7 --wait` (about $1.25, results in `data/runs/` and `data/mn*_v7.log`).
6. Compare the per source table with the previous version. Spot check a new source first with `train/probe.py`.

## Rules

- Every clip must look like a Spotify preview (96kbps 44.1kHz stereo MP3, at most 30s, cut from 30% into the song, `to_preview`). Otherwise the model learns the encoding, not the generator.
- Humans must come from several sources, including Spotify 2023+ releases by established artists. Spotify only humans taught "not a mastered Spotify release = AI", no 2023+ humans taught "modern production = AI".
- Eval and train never share tracks or artists.
- Decoded audio is larger than pod RAM, so `load_pcm` memory maps `.npy` files. Never load them eagerly.
- Python 3.14 defaults to forkserver, so the decode pool uses `get_context("fork")`.
- Never train on the desktop GTX 1080 (it blanked the monitor). Use RunPod.
- `huggingface_hub` 2.x has no `upload_large_folder`. `upload_folder` with hf_xet is resumable.
- Loudly MANTA is Mureka underneath, VEGA is Loudly's own. Udio audio is DRM protected, not collectable. TopMediai, Musicful, MusicWave and Tad AI are Suno.
- ArtifactBench, HAIM and SONICS are CC BY-NC. Scraped audio (Spotify, Deezer, Suno, ElevenLabs, Lyria, MusicGPT, Boomy) stays private.

## The extension decides on evidence first, audio last (2026-09-30)

Every audio detector flagged 5 to 25% of some real modern artists. Order in `src/store/ai-store.ts` is blocklist, release before 2023, Deezer label, verified artist, audio model.

- Deezer `Album.hasIdentifiedAIContent` (`src/lib/ai-evidence.ts`) labels most known AI songs and no disputed human ones. When Deezer carries a song unlabeled, no song trashes alone and the artist needs 3 songs at 0.97 or more.
- Spotify verified artists skip audio entirely (almost no AI artist is verified).
- If audio is revisited, Deezer's speed invariant log frequency fakeprint (Dugelay et al. 2026) is the candidate.
- Test any new model on `data/probe_{trfn,cg,lxaes,lxvix,moneyflip,slowed,speed}.json` (human catalogs and speed shifted clips, never trained on).

## Current model

mn10_v6 (`data/runs/mn10_v6.pt`, eval AUC 0.993), shipped as `detector-mn10-v6.onnx` from the public HF repo 0don/trashbin-plus-ai. Weakest on AIVA, Boomy, Mubert, current Udio and Stable Audio 3. A new version ships under a new file name. Bump `MODEL_ASSET` in `src/lib/ai-engine.ts` and the result cache key in `src/store/ai-store.ts`.
