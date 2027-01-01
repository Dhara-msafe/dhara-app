/**
 * Turns a finished letter into a PDF on the device. Nothing is sent to the
 * server: these letters hold names, addresses and amounts.
 *
 * Phone: makes the PDF file and opens the phone's own save/share sheet.
 * Web: opens the browser's print window, which has "Save as PDF".
 */
import { Platform } from 'react-native';
import { letterHtml, pdfFileName } from './letterHtml';
import { shareExternal } from './outbound';

/** An A4 sheet, in points. Without it phones make a US Letter page. Android
 *  takes the margins from the page's own @page rule; iPhone only from here. */
const MARGIN = 57; // 20 mm
export const A4_PAPER = {
  width: 595, height: 842,
  margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
};

/** Opens the browser's print window for a page of HTML (web only). */
function printOnWeb(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    frame.onload = () => {
      const win = frame.contentWindow;
      if (!win) { frame.remove(); reject(new Error('Could not open the print window.')); return; }
      win.onafterprint = () => setTimeout(() => frame.remove(), 500);
      win.focus();
      win.print();
      resolve();
    };
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
}

/** Opens the print window, on a phone or in the browser. */
export async function printHtml(html: string, paper: Partial<typeof A4_PAPER> = {}): Promise<void> {
  if (Platform.OS === 'web') return printOnWeb(html);
  const Print = await import('expo-print');
  await Print.printAsync({ html, ...A4_PAPER, ...paper });
}

export async function saveHtmlAsPdf(html: string, fileName: string, paper: Partial<typeof A4_PAPER> = {}): Promise<void> {
  if (Platform.OS === 'web') return printOnWeb(html);
  const [Print, Sharing, fs] = await Promise.all([
    import('expo-print'), import('expo-sharing'), import('expo-file-system/legacy'),
  ]);
  const { uri } = await Print.printToFileAsync({ html, ...A4_PAPER, ...paper });
  // The print module picks a random name; the person should see a clear one.
  const named = `${fs.cacheDirectory}${fileName}`;
  await fs.deleteAsync(named, { idempotent: true });
  await fs.moveAsync({ from: uri, to: named });
  if (!(await Sharing.isAvailableAsync())) throw new Error('This phone cannot save or share files.');
  await Sharing.shareAsync(named, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: fileName });
}

/** The Share button of a letter. A phone shares the PDF, so the letter arrives
 *  as it prints. A browser cannot make the file here, so it shares the words. */
export async function shareLetter(title: string, text: string): Promise<void> {
  if (Platform.OS === 'web') await shareExternal({ message: text, title });
  else await saveHtmlAsPdf(letterHtml(title, text), pdfFileName(title));
}
