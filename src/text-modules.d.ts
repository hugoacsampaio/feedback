/**
 * The embed bundle is imported by `src/routes/embed.ts` as a string. Wrangler
 * and the vitest pool both do that through a Text module rule; `tsc` needs to
 * be told separately, because the file it is resolving does not exist until
 * `npm run build:embed` has run.
 */
declare module '*.txt' {
  const content: string;
  export default content;
}

/**
 * `?raw` gives a module's own source as a string. `test/notify.test.ts` uses it
 * to assert which endpoint the poller calls — a check that has to read the code
 * rather than run it, from inside workerd, which has no filesystem.
 */
declare module '*?raw' {
  const content: string;
  export default content;
}
