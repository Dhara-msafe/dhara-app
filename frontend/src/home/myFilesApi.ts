/** Server calls behind My files: real deletes, and saving to the device. */
import { API_BASE } from '../auth';
import { photoUrl } from '../missing/support';
import { saveBase64Image, saveRemoteFile } from './savedFile';

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const scanUrl = (id: string) => `${API_BASE}/api/scan/history/detail/${encodeURIComponent(id)}`;
const complaintUrl = (id: string) => `${API_BASE}/api/fir/session/${encodeURIComponent(id)}`;
export const proofUrl = (sessionId: string, fileId: string) => `${complaintUrl(sessionId)}/evidence/${encodeURIComponent(fileId)}`;

/** 404 means it is already gone, which is what the person asked for. */
async function remove(url: string, token: string) {
  const res = await fetch(url, { method: 'DELETE', headers: auth(token) });
  if (!res.ok && res.status !== 404) throw new Error(`HTTP ${res.status}`);
}

export const deleteComplaint = (id: string, token: string) => remove(complaintUrl(id), token);
export const deleteProof = (sessionId: string, fileId: string, token: string) => remove(proofUrl(sessionId, fileId), token);
export const deleteScan = (id: string, token: string) => remove(scanUrl(id), token);
export const deleteMissingPhoto = (draftId: string, fileId: string, token: string) => remove(photoUrl(draftId, fileId), token);

export const saveComplaintPdf = (id: string, token: string) =>
  saveRemoteFile({ url: `${complaintUrl(id)}/draft.pdf`, token, name: 'Police_complaint.pdf', type: 'application/pdf' });

export async function saveScanPhoto(id: string, token: string) {
  const res = await fetch(scanUrl(id), { headers: auth(token) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { photo_base64: photo } = await res.json();
  if (!photo) throw new Error('No photo');
  await saveBase64Image(photo, 'Scanned_document.jpg');
}
