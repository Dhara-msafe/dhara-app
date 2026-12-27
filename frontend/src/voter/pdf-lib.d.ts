declare module 'pdf-lib/dist/pdf-lib.min.js' {
  export * from 'pdf-lib';
  const lib: typeof import('pdf-lib') | undefined;
  export default lib;
}
