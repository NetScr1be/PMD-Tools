/** esbuild's `base64` loader (esbuild.config.mjs) turns a `.ttf` import into Base64 text. */
declare module '*.ttf' {
  const base64: string;
  export default base64;
}
