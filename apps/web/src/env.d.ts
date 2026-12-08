interface ImportMetaEnv {
  /** 中繼伺服器位址（打包時指定）。開發模式沒指定時用同一台主機的 8787 埠；正式版沒指定就不開放連線房間 */
  readonly VITE_RELAY_URL?: string;
}
