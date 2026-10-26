import type { SourceLocator } from '../engine/types';
import type { Chapter, DocumentBook, Paragraph } from '../ingest/types';

/**
 * A paragraph with optional heading semantics for structured visual rendering.
 */
export interface StructuredParagraph extends Paragraph {
  readonly text: string;
  readonly locator: SourceLocator;
  readonly isHeading?: boolean;
  readonly headingLevel?: 1 | 2 | 3;
}

const chapter1Paragraphs: readonly StructuredParagraph[] = [
  {
    text: 'Chapter 1: The Mechanics of Modern Speed Reading',
    locator: { kind: 'cfi', cfi: 'epubcfi(/6/2[ch1]!/4/2)' },
    isHeading: true,
    headingLevel: 1,
  },
  {
    text: 'Traditional reading is constrained by ocular motor mechanics. When reading across a printed line, the human eye does not glide smoothly; instead, it executes rapid ballistic jumps known as saccades, pausing at each fixation stop for two hundred to three hundred milliseconds.',
    locator: { kind: 'cfi', cfi: 'epubcfi(/6/2[ch1]!/4/4)' },
  },
  {
    text: 'During these fixation stops, the visual cortex absorbs visual data, but much of the field is wasted on empty margins and repetitive movements. Rapid Serial Visual Presentation (RSVP) eliminates this mechanical bottleneck entirely by holding words at a stationary reticle.',
    locator: { kind: 'cfi', cfi: 'epubcfi(/6/2[ch1]!/4/6)' },
  },
  {
    text: 'Optimal Recognition Point (ORP)',
    locator: { kind: 'cfi', cfi: 'epubcfi(/6/2[ch1]!/4/8)' },
    isHeading: true,
    headingLevel: 2,
  },
  {
    text: 'Every word has a sweet spot — roughly thirty percent into its length — termed the Optimal Recognition Point (ORP). When the gaze locks directly onto this pivot character, the brain identifies the word immediately with minimal foveal scanning.',
    locator: { kind: 'cfi', cfi: 'epubcfi(/6/2[ch1]!/4/10)' },
  },
  {
    text: '“Do you mean,” asked the student, “that our eyes waste over eighty percent of their energy simply moving left to right?” “Precisely,” replied the instructor; “fixation—not cognitive comprehension—is the true constraint.”',
    locator: { kind: 'cfi', cfi: 'epubcfi(/6/2[ch1]!/4/12)' },
  },
  {
    text: 'Cadence, Punctuation & Micro-Pauses',
    locator: { kind: 'cfi', cfi: 'epubcfi(/6/2[ch1]!/4/14)' },
    isHeading: true,
    headingLevel: 2,
  },
  {
    text: 'Natural language possesses rhythm and breathing intervals. A uniform word presentation cadence induces cognitive fatigue and reduces comprehension over sustained reading sessions.',
    locator: { kind: 'cfi', cfi: 'epubcfi(/6/2[ch1]!/4/16)' },
  },
  {
    text: 'To solve this, modern RSVP engines apply dynamic cadence modulation: comma pauses (1.5× micro-pause), semicolon and em-dash stops (1.5× clause consolidation), sentence boundaries (2.1× sentence integration pause), and paragraph breath pauses (2.5× structural pause).',
    locator: { kind: 'cfi', cfi: 'epubcfi(/6/2[ch1]!/4/18)' },
  },
];

const chapter2Paragraphs: readonly StructuredParagraph[] = [
  {
    text: 'Chapter 2: Training the High-Speed Mind',
    locator: { kind: 'cfi', cfi: 'epubcfi(/6/4[ch2]!/4/2)' },
    isHeading: true,
    headingLevel: 1,
  },
  {
    text: 'High-velocity reading is an active cognitive skill requiring visual relaxation and focused attention. By beginning with an initial ramp-up cadence and gradually accelerating through comfortable increments of ten words per minute, readers effortlessly train their minds to absorb complex prose at speeds exceeding six hundred words per minute.',
    locator: { kind: 'cfi', cfi: 'epubcfi(/6/4[ch2]!/4/4)' },
  },
  {
    text: 'As the visual stream flows without jitter, the inner vocalization fades away. Comprehension shifts from auditory subvocalization into direct semantic cognition — a seamless, vivid immersion into the author’s thoughts.',
    locator: { kind: 'cfi', cfi: 'epubcfi(/6/4[ch2]!/4/6)' },
  },
];

const allParagraphs: readonly StructuredParagraph[] = [
  ...chapter1Paragraphs,
  ...chapter2Paragraphs,
];

const totalBytes = allParagraphs.reduce(
  (sum, p) => sum + new TextEncoder().encode(p.text).byteLength,
  0,
);

const chapters: readonly Chapter[] = [
  {
    id: 'ch-1',
    title: 'The Mechanics of Modern Speed Reading',
    locator: { kind: 'cfi', cfi: 'epubcfi(/6/2[ch1]!/4/2)' },
    paragraphs: chapter1Paragraphs,
  },
  {
    id: 'ch-2',
    title: 'Training the High-Speed Mind',
    locator: { kind: 'cfi', cfi: 'epubcfi(/6/4[ch2]!/4/2)' },
    paragraphs: chapter2Paragraphs,
  },
];

export const SAMPLE_BOOK: DocumentBook = {
  id: 'sample-primer',
  title: 'The Visual Flow: Principles of Rapid Reading',
  author: 'Cognitive Reading Institute',
  chapters,
  paragraphs: allParagraphs,
  format: 'text',
  byteSize: totalBytes,
  virtualLocations: Math.max(1, Math.ceil(totalBytes / 1500)),
};
