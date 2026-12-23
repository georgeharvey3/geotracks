/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_FIREBASE_DB_URL: string;
  readonly VITE_FIREBASE_API_KEY: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN: string;
  readonly VITE_FIREBASE_PROJECT_ID: string;
  readonly VITE_FIREBASE_STORAGE_BUCKET: string;
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID: string;
  readonly VITE_FIREBASE_APP_ID: string;
  /** The Spotify app the review screen signs in against. Public; see `config.ts`. */
  readonly VITE_SPOTIFY_CLIENT_ID: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface SpotifyPlaybackData {
  isPaused: boolean;
  isBuffering: boolean;
  position: number;
  duration: number;
}

interface SpotifyPlaybackEvent {
  data: SpotifyPlaybackData;
}

interface SpotifyPlaybackError {
  code: string;
  message: string;
  /** False when trying the same track again cannot help. */
  recoverable: boolean;
}

interface SpotifyEmbedController {
  /** Starts from idle as well as from a pause. Safe to repeat. */
  resume(): void;
  pause(): void;
  /** Plays from the top, without reloading the embed. */
  restart(): void;
  seek(position: number): void;
  loadUri(uri: string): void;
  addListener(event: "ready", callback: () => void): void;
  addListener(event: "playback_started", callback: () => void): void;
  addListener(
    event: "playback_update",
    callback: (e: SpotifyPlaybackEvent) => void,
  ): void;
  addListener(
    event: "error",
    callback: (e: { data?: SpotifyPlaybackError }) => void,
  ): void;
  destroy(): void;
}

interface SpotifyIFrameAPIOptions {
  uri: string;
  width?: string | number;
  height?: string | number;
}

interface SpotifyIFrameAPI {
  createController(
    element: HTMLElement,
    options: SpotifyIFrameAPIOptions,
    callback: (controller: SpotifyEmbedController) => void,
  ): void;
}

interface Window {
  onSpotifyIframeApiReady?: (IFrameAPI: SpotifyIFrameAPI) => void;
  /**
   * Where `index.html` leaves the API when the script beats the app's bundle to
   * the handshake. Read once, by `src/spotify/iframeApi.ts`.
   */
  spotifyIFrameApi?: SpotifyIFrameAPI;
}
