declare module 'foliate-js/epub.js' {
  export class EPUB {
    constructor(options: {
      loadText: (uri: string) => Promise<string | null>;
      loadBlob: (uri: string) => Promise<Blob | ArrayBuffer | null>;
      getSize: (uri: string) => number;
      sha1: (str: string) => Promise<string>;
    });
    init(): Promise<this>;
    sections?: { idref?: string }[];
    loadDocument(section: unknown): Promise<Document>;
    destroy(): void;
  }
}

declare module 'foliate-js/epubcfi.js' {
  export const isCFI: RegExp;
  export function joinIndir(...xs: string[]): string;
  export function parse(cfi: string): any;
  export function collapse(x: any, toEnd?: boolean): any;
  export function compare(a: any, b: any): number;
  export function fromRange(range: Range, filter?: (node: Node) => number): string;
  export function toRange(doc: Document, parts: any, filter?: (node: Node) => number): Range;
  export function fromElements(elements: Element[]): string[];
  export function toElement(doc: Document, parts: any): Element;
}
