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
