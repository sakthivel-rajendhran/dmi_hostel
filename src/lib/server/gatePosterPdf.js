import qrcode from "qrcode";

/**
 * Generates a valid A4 Landscape PDF (%PDF-1.4) containing the college title
 * and a crisp, high-contrast vector QR code for the permanent Gate QR token.
 */
export function buildGateQrPosterPdf({
  token,
  collegeName = "DMI COLLEGE OF ENGINEERING",
}) {
  if (!token || typeof token !== "string") {
    throw new Error("Valid Gate QR token is required to build PDF.");
  }

  const qr = qrcode.create(token, { errorCorrectionLevel: "H" });
  const size = qr.modules.size;

  // A4 Landscape in PDF points (1 pt = 1/72 inch)
  const pageW = 841.89;
  const pageH = 595.28;

  // QR square dimensions (~106mm = 300pt) centered below title
  const qrBoxSize = 300;
  const quietModules = 2;
  const totalModules = size + quietModules * 2;
  const cell = qrBoxSize / totalModules;
  const qrX = (pageW - qrBoxSize) / 2;
  const qrY = 95;

  const ops = [];

  // White page background
  ops.push("1 1 1 rg");
  ops.push(`0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)} re f`);

  // Subtle outer poster border (#3446a5)
  ops.push("0.204 0.275 0.647 RG");
  ops.push("2 w");
  ops.push(`24 24 ${(pageW - 48).toFixed(2)} ${(pageH - 48).toFixed(2)} re S`);

  // Title: DMI COLLEGE OF ENGINEERING (centered roughly using char width estimate)
  const safeTitle = collegeName.replace(/[()\\]/g, "");
  const titleFontSize = 26;
  const approxTitleWidth = safeTitle.length * titleFontSize * 0.58;
  const titleX = Math.max(40, (pageW - approxTitleWidth) / 2);
  const titleY = pageH - 96;

  ops.push("BT");
  ops.push(`/F1 ${titleFontSize} Tf`);
  ops.push("0.067 0.098 0.212 rg");
  ops.push(`1 0 0 1 ${titleX.toFixed(2)} ${titleY.toFixed(2)} Tm`);
  ops.push(`(${safeTitle}) Tj`);
  ops.push("ET");

  // Subtitle
  const subText = "HOSTEL GATE QR POSTER";
  const subSize = 13;
  const approxSubWidth = subText.length * subSize * 0.56;
  const subX = Math.max(40, (pageW - approxSubWidth) / 2);
  const subY = titleY - 28;

  ops.push("BT");
  ops.push(`/F1 ${subSize} Tf`);
  ops.push("0.204 0.275 0.647 rg");
  ops.push(`1 0 0 1 ${subX.toFixed(2)} ${subY.toFixed(2)} Tm`);
  ops.push(`(${subText}) Tj`);
  ops.push("ET");

  // Crisp white QR background with subtle border
  ops.push("1 1 1 rg");
  ops.push(`${qrX.toFixed(2)} ${qrY.toFixed(2)} ${qrBoxSize.toFixed(2)} ${qrBoxSize.toFixed(2)} re f`);

  // Pure black vector QR modules (PDF Y-axis goes bottom-up)
  ops.push("0 0 0 rg");
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (qr.modules.get(r, c)) {
        const x = qrX + (c + quietModules) * cell;
        const y = qrY + qrBoxSize - (r + quietModules + 1) * cell;
        ops.push(`${x.toFixed(3)} ${y.toFixed(3)} ${(cell + 0.05).toFixed(3)} ${(cell + 0.05).toFixed(3)} re f`);
      }
    }
  }

  const contentStream = ops.join("\n");
  const contentLen = Buffer.byteLength(contentStream, "utf8");

  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    `5 0 obj\n<< /Length ${contentLen} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
  ];

  const header = "%PDF-1.4\n";
  const offsets = [0];
  let cursor = Buffer.byteLength(header, "utf8");

  for (const obj of objects) {
    offsets.push(cursor);
    cursor += Buffer.byteLength(obj, "utf8");
  }

  const xrefStart = cursor;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n`, "0000000000 65535 f \n"];
  for (let i = 1; i < offsets.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return Buffer.from(header + objects.join("") + xrefLines.join("") + trailer, "utf8");
}
