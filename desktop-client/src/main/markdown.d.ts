// Text files built into the app with Vite's ?raw.
declare module '*.md?raw' {
  const text: string
  export default text
}
