document.addEventListener('DOMContentLoaded', async () => {
  const form = document.getElementById('resultSearchForm');
  const errBox = document.getElementById('resultErrorAlert');
  const card = document.getElementById('resultDisplayCard');
  const checkBtn = document.getElementById('checkResultBtn');
  const pdfFrame = document.getElementById('marksheetPdfFrame');

  const esc = (str) =>
    String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  // Pre-fill query params if arriving from a WhatsApp result link
  const params = new URLSearchParams(window.location.search);
  if (params.get('roll')) document.getElementById('resRollNumber').value = params.get('roll');
  if (params.get('class')) document.getElementById('resClassName').value = params.get('class');
  if (params.get('session')) document.getElementById('resSession').value = params.get('session');
  if (params.get('exam')) document.getElementById('resExamType').value = params.get('exam');

  // Load published sessions & exam types cleanly
  try {
    const metaRes = await fetch('/api/results/meta');
    if (metaRes.ok) {
      const meta = await metaRes.json();
      if (meta.sessions && meta.sessions.length) {
        const sesSel = document.getElementById('resSession');
        const current = sesSel.value;
        const merged = Array.from(new Set([...meta.sessions, '2025-26', '2026-27']));
        sesSel.innerHTML = merged.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
        if (current) sesSel.value = current;
      }
      if (meta.examTypes && meta.examTypes.length) {
        const exSel = document.getElementById('resExamType');
        const current = exSel.value;
        const merged = Array.from(new Set([...meta.examTypes, 'Unit Test', 'Half Yearly', 'Annual']));
        exSel.innerHTML = merged.map((e) => `<option value="${esc(e)}">${esc(e)}</option>`).join('');
        if (current) exSel.value = current;
      }
    }
  } catch {
    // Keep default options if metadata endpoint fails
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.checkValidity()) {
      form.classList.add('was-validated');
      return;
    }

    errBox.classList.add('d-none');
    card.classList.add('d-none');
    checkBtn.disabled = true;
    checkBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Checking Result...';

    try {
      const payload = {
        rollNumber: document.getElementById('resRollNumber').value.trim(),
        className: document.getElementById('resClassName').value,
        academicSession: document.getElementById('resSession').value,
        examType: document.getElementById('resExamType').value,
      };

      const res = await fetch('/api/results/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Result not found.');

      const r = data.result;
      document.getElementById('outStudentName').textContent = r.studentName;
      document.getElementById('outSubMeta').textContent = r.fatherName ? `Father's Name: ${r.fatherName}` : 'Virat Children Academy, Kuchaman City';
      document.getElementById('outRollNumber').textContent = r.rollNumber;
      document.getElementById('outClassSection').textContent = `${r.className}${r.section ? ' - ' + r.section : ''}`;
      document.getElementById('outExamMeta').textContent = `${r.examType} (${r.academicSession})`;
      document.getElementById('outPubStatus').textContent = `${r.publicationStatus} • ${r.resultStatus || 'PASS'}`;

      const subWrap = document.getElementById('subjectMarksWrap');
      if (Array.isArray(r.subjects) && r.subjects.length > 0) {
        subWrap.classList.remove('d-none');
        document.getElementById('outSubjectsBody').innerHTML = r.subjects
          .map(
            (s) => `<tr>
              <td>${esc(s.subject)}</td>
              <td class="text-end">${esc(s.maxMarks)}</td>
              <td class="text-end fw-bold">${esc(s.obtainedMarks)}</td>
            </tr>`
          )
          .join('');
        document.getElementById('outMaxMarks').textContent = r.maxMarks;
        document.getElementById('outTotalMarks').textContent = r.totalMarks;
        document.getElementById('outPctGrade').textContent = `${Number(r.percentage).toFixed(2)}% • Grade ${r.grade || '-'}`;
      } else {
        subWrap.classList.add('d-none');
      }

      document.getElementById('downloadPdfBtn').href = r.downloadUrl;
      pdfFrame.src = r.previewUrl;
      card.classList.remove('d-none');
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('d-none');
    } finally {
      checkBtn.disabled = false;
      checkBtn.innerHTML = '<i class="bi bi-file-earmark-check-fill me-2"></i>CHECK &amp; DOWNLOAD RESULT';
    }
  });

  document.getElementById('printMarksheetBtn').addEventListener('click', () => {
    try {
      if (pdfFrame.contentWindow) {
        pdfFrame.contentWindow.focus();
        pdfFrame.contentWindow.print();
        return;
      }
    } catch {
      // Fallback to page print
    }
    window.print();
  });
});
