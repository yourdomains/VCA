const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

const PRIVATE_BASE = path.resolve(process.cwd(), 'private_storage', 'marksheets');

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function sanitizeSegment(str) {
  return String(str || 'unknown')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function computeGrade(percentage) {
  if (percentage >= 91) return 'A1';
  if (percentage >= 81) return 'A2';
  if (percentage >= 71) return 'B1';
  if (percentage >= 61) return 'B2';
  if (percentage >= 51) return 'C1';
  if (percentage >= 41) return 'C2';
  if (percentage >= 33) return 'D';
  return 'E';
}

function getMarksheetStoragePath({ academicSession, examType, className, rollNumber }) {
  const dir = path.join(
    PRIVATE_BASE,
    sanitizeSegment(academicSession),
    sanitizeSegment(examType)
  );
  ensureDir(dir);
  const fileName = `${sanitizeSegment(className)}_${sanitizeSegment(rollNumber)}.pdf`;
  return {
    absolutePath: path.join(dir, fileName),
    relativePath: path.relative(process.cwd(), path.join(dir, fileName)),
  };
}

function generateMarksheetPdf(record) {
  return new Promise((resolve, reject) => {
    try {
      const { absolutePath, relativePath } = getMarksheetStoragePath({
        academicSession: record.academic_session,
        examType: record.exam_type,
        className: record.class_name,
        rollNumber: record.roll_number,
      });

      const doc = new PDFDocument({ size: 'A4', margin: 40 });
      const stream = fs.createWriteStream(absolutePath);
      doc.pipe(stream);

      const pageW = doc.page.width;
      const pageH = doc.page.height;
      const royalBlue = '#0B3B8C';
      const skyBlue = '#2EA3F2';
      const gold = '#D4A017';
      const darkInk = '#10203A';
      const muted = '#55657D';

      // Outer & inner decorative borders
      doc.rect(20, 20, pageW - 40, pageH - 40).lineWidth(2.5).stroke(royalBlue);
      doc.rect(26, 26, pageW - 52, pageH - 52).lineWidth(0.8).stroke(gold);

      // Header Banner
      doc.rect(34, 34, pageW - 68, 96).fill('#F4F8FF');
      const logoPath = path.resolve(process.cwd(), 'public', 'assets', 'images', 'vca-logo.jpg');
      if (fs.existsSync(logoPath)) {
        doc.image(logoPath, 48, 44, { width: 74, height: 74 });
      }

      doc
        .fillColor(royalBlue)
        .font('Helvetica-Bold')
        .fontSize(20)
        .text('VIRAT CHILDREN ACADEMY', 132, 48, { width: pageW - 180, align: 'center' });
      doc
        .fillColor(darkInk)
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .text('Mandawara, Kuchaman City, Rajasthan – 341533, India', 132, 75, {
          width: pageW - 180,
          align: 'center',
        });
      doc
        .fillColor(muted)
        .font('Helvetica')
        .fontSize(9.5)
        .text('Phone & WhatsApp: +91 99830 72100', 132, 92, {
          width: pageW - 180,
          align: 'center',
        });

      // Examination Title Bar
      doc.rect(34, 138, pageW - 68, 30).fill(royalBlue);
      doc
        .fillColor('#FFFFFF')
        .font('Helvetica-Bold')
        .fontSize(12)
        .text(
          `STATEMENT OF MARKS — ${String(record.exam_type || '').toUpperCase()} (${record.academic_session})`,
          34,
          147,
          { width: pageW - 68, align: 'center' }
        );

      // Student Details Grid
      let y = 182;
      doc.rect(34, y, pageW - 68, 86).lineWidth(1).stroke('#C8D8F0');
      doc.fillColor(darkInk).fontSize(10);

      const leftX = 48;
      const rightX = 325;

      doc.font('Helvetica-Bold').text('Student Name:', leftX, y + 12);
      doc.font('Helvetica').text(record.student_name || '-', leftX + 95, y + 12);

      doc.font('Helvetica-Bold').text('Roll Number:', rightX, y + 12);
      doc.font('Helvetica').text(String(record.roll_number || '-'), rightX + 90, y + 12);

      doc.font('Helvetica-Bold').text("Father's Name:", leftX, y + 36);
      doc.font('Helvetica').text(record.father_name || '-', leftX + 95, y + 36);

      doc.font('Helvetica-Bold').text('Class & Section:', rightX, y + 36);
      doc
        .font('Helvetica')
        .text(
          `${record.class_name}${record.section ? ' - ' + record.section : ''}`,
          rightX + 90,
          y + 36
        );

      doc.font('Helvetica-Bold').text("Mother's Name:", leftX, y + 60);
      doc.font('Helvetica').text(record.mother_name || '-', leftX + 95, y + 60);

      doc.font('Helvetica-Bold').text('Academic Session:', rightX, y + 60);
      doc.font('Helvetica').text(record.academic_session || '-', rightX + 90, y + 60);

      // Subject Marks Table
      y = 286;
      const colSno = 34;
      const colSub = 78;
      const colMax = 320;
      const colObt = 400;
      const colGrd = 485;
      const tableW = pageW - 68;

      doc.rect(colSno, y, tableW, 26).fill('#EAF5FF').stroke(royalBlue);
      doc.fillColor(royalBlue).font('Helvetica-Bold').fontSize(10);
      doc.text('S.No', colSno + 8, y + 8);
      doc.text('Subject', colSub + 8, y + 8);
      doc.text('Max Marks', colMax + 8, y + 8);
      doc.text('Obtained', colObt + 8, y + 8);
      doc.text('Grade', colGrd + 8, y + 8);

      y += 26;
      const subjects = Array.isArray(record.subjects) ? record.subjects : [];
      doc.font('Helvetica').fontSize(10).fillColor(darkInk);

      subjects.forEach((sub, idx) => {
        if (y > pageH - 180) {
          doc.addPage();
          y = 50;
        }
        const rowH = 24;
        if (idx % 2 === 1) {
          doc.rect(colSno, y, tableW, rowH).fill('#FAFCFF');
        }
        doc.rect(colSno, y, tableW, rowH).lineWidth(0.5).stroke('#D6E2F5');
        doc.fillColor(darkInk);
        doc.text(String(idx + 1), colSno + 10, y + 7);
        doc.text(String(sub.subject || '-'), colSub + 8, y + 7, { width: 230 });
        doc.text(String(sub.maxMarks ?? 100), colMax + 16, y + 7);
        doc.text(String(sub.obtainedMarks ?? 0), colObt + 16, y + 7);
        const subPct = sub.maxMarks > 0 ? (sub.obtainedMarks / sub.maxMarks) * 100 : 0;
        doc.text(computeGrade(subPct), colGrd + 16, y + 7);
        y += rowH;
      });

      // Totals Row
      doc.rect(colSno, y, tableW, 28).fill('#F4F8FF').stroke(royalBlue);
      doc.fillColor(royalBlue).font('Helvetica-Bold').fontSize(10.5);
      doc.text('TOTAL', colSub + 8, y + 8);
      doc.text(String(record.max_marks ?? 0), colMax + 16, y + 8);
      doc.text(String(record.total_marks ?? 0), colObt + 16, y + 8);
      doc.text(record.grade || '-', colGrd + 16, y + 8);

      // Summary Box
      y += 44;
      doc.rect(34, y, tableW, 66).lineWidth(1).stroke(skyBlue);
      doc.fillColor(darkInk).font('Helvetica-Bold').fontSize(10.5);
      doc.text(`Percentage: ${Number(record.percentage || 0).toFixed(2)}%`, 50, y + 14);
      doc.text(`Overall Grade: ${record.grade || '-'}`, 240, y + 14);
      doc.text(`Result Status: ${record.result_status || 'PASS'}`, 400, y + 14);

      doc.font('Helvetica-Bold').fontSize(10).text('Remarks:', 50, y + 40);
      doc.font('Helvetica').text(record.remarks || 'Keep up the good work.', 110, y + 40, { width: 420 });

      // Signatures Footer
      const sigY = pageH - 110;
      doc.fillColor(darkInk).font('Helvetica').fontSize(9.5);
      doc.text(`Date: ${new Date().toLocaleDateString('en-IN')}`, 48, sigY + 18);

      doc.moveTo(225, sigY + 12).lineTo(355, sigY + 12).stroke('#90A4C4');
      doc.text('Class Teacher', 255, sigY + 18);

      doc.moveTo(405, sigY + 12).lineTo(540, sigY + 12).stroke('#90A4C4');
      doc.text('Principal / Controller', 425, sigY + 18);

      doc
        .fillColor(muted)
        .fontSize(8)
        .text(
          'Official Digital Marksheet — Virat Children Academy, Mandawara, Kuchaman City, Rajasthan (341533)',
          34,
          pageH - 54,
          { width: pageW - 68, align: 'center' }
        );

      doc.end();
      stream.on('finish', () => resolve({ absolutePath, relativePath }));
      stream.on('error', reject);
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = {
  PRIVATE_BASE,
  ensureDir,
  computeGrade,
  getMarksheetStoragePath,
  generateMarksheetPdf,
};
