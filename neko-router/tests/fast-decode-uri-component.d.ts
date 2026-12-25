declare module 'fast-decode-uri-component' {
  /** Decodes a URI component; returns `null` on malformed input. */
  export default function fastDecode(s: string): string | null;
}
