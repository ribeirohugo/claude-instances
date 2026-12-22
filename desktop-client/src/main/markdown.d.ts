// Text files built into the app with Vite's ?raw.
declare module '*.md?raw' {
  const text: string
  export default text
}

// Files copied into the build with electron-vite's ?asset: the import is their path.
declare module '*?asset' {
  const path: string
  export default path
}
