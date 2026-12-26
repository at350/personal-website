/** Whether the reader has asked the browser to spare their data. Only some
    browsers say; the rest are read as no. */
export function savesData(): boolean {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  return connection?.saveData === true;
}
