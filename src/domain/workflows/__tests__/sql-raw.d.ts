// Vite and Vitest load a file's text with ?raw; typed here so both the web and
// the server tsconfig (which has no vite/client types) accept the seed import.
declare module '*.sql?raw' {
  const text: string
  export default text
}
