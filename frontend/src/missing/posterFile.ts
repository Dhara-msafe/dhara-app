/** The poster as a file, on a phone. The web has its own: posterFile.web.ts. */
import { printHtml, saveHtmlAsPdf } from '../letterPdf';
import { POSTER_PAPER, posterHtml, type Poster } from './poster';

export type PosterFile = { html: string; file?: File };
export const makePosterFile = async (poster: Poster, _fileName: string): Promise<PosterFile> => ({ html: posterHtml(poster) });
export const printPoster = (p: PosterFile) => printHtml(p.html, POSTER_PAPER);
/** Opens the phone's share menu with the PDF in it: WhatsApp, mail, save to files. */
export async function sharePoster(p: PosterFile, fileName: string): Promise<'shared' | 'saved'> {
  await saveHtmlAsPdf(p.html, fileName, POSTER_PAPER);
  return 'shared';
}
