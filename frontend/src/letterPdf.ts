/**
 * Turns a finished letter into a PDF on the device. Nothing is sent to the
 * server: these letters hold names, addresses and amounts.
 *
 * Phone: makes the PDF file and opens the phone's own save/share sheet.
 * Web: opens the browser's print window, which has "Save as PDF".
 */
import { Platform } from 'react-native';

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

export async function saveHtmlAsPdf(html: string, fileName: string): Promise<void> {
  if (Platform.OS === 'web') return printOnWeb(html);
  const [Print, Sharing, fs] = await Promise.all([
    import('expo-print'), import('expo-sharing'), import('expo-file-system/legacy'),
  ]);
  const { uri } = await Print.printToFileAsync({ html });
  // The print module picks a random name; the person should see a clear one.
  const named = `${fs.cacheDirectory}${fileName}`;
  await fs.deleteAsync(named, { idempotent: true });
  await fs.moveAsync({ from: uri, to: named });
  if (!(await Sharing.isAvailableAsync())) throw new Error('This phone cannot save or share files.');
  await Sharing.shareAsync(named, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: fileName });
}
