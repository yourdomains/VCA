document.addEventListener('DOMContentLoaded', () => {
  const cfg = window.VCA_SITE_CONFIG;
  if (!cfg) return;

  // Navbar scroll elevation
  const navbar = document.querySelector('.vca-navbar');
  window.addEventListener('scroll', () => {
    if (!navbar) return;
    if (window.scrollY > 24) navbar.classList.add('scrolled');
    else navbar.classList.remove('scrolled');
  });

  // Render About Us text
  const aboutIntro = document.getElementById('aboutIntroText');
  const visionText = document.getElementById('visionText');
  const missionText = document.getElementById('missionText');
  const highlightsList = document.getElementById('aboutHighlights');
  if (aboutIntro) aboutIntro.textContent = cfg.about.intro;
  if (visionText) visionText.textContent = cfg.about.vision;
  if (missionText) missionText.textContent = cfg.about.mission;
  if (highlightsList) {
    highlightsList.innerHTML = cfg.about.highlights
      .map((item) => `<li class="d-flex align-items-start gap-2 mb-2"><i class="bi bi-check-circle-fill text-primary mt-1"></i><span>${escapeHtml(item)}</span></li>`)
      .join('');
  }

  // Render Academics
  const academicsGrid = document.getElementById('academicsGrid');
  if (academicsGrid) {
    academicsGrid.innerHTML = cfg.academics
      .map(
        (item) => `
        <div class="col-md-6 col-lg-3">
          <div class="vca-card">
            <div class="vca-icon-box"><i class="bi ${escapeHtml(item.icon)}"></i></div>
            <span class="badge bg-primary-subtle text-primary mb-2">${escapeHtml(item.classes)}</span>
            <h3 class="h5 fw-bold mb-2">${escapeHtml(item.level)}</h3>
            <p class="text-secondary small mb-0">${escapeHtml(item.description)}</p>
          </div>
        </div>`
      )
      .join('');
  }

  // Render Facilities
  const facilitiesGrid = document.getElementById('facilitiesGrid');
  if (facilitiesGrid) {
    facilitiesGrid.innerHTML = cfg.facilities
      .map(
        (fac) => `
        <div class="col-md-6 col-lg-3">
          <div class="vca-card">
            <div class="vca-icon-box"><i class="bi ${escapeHtml(fac.icon)}"></i></div>
            <h3 class="h5 fw-bold mb-2">${escapeHtml(fac.title)}</h3>
            <p class="text-secondary small mb-0">${escapeHtml(fac.description)}</p>
          </div>
        </div>`
      )
      .join('');
  }

  // Render Teachers (with clear editable placeholders)
  const teachersGrid = document.getElementById('teachersGrid');
  if (teachersGrid) {
    teachersGrid.innerHTML = cfg.teachers
      .map(
        (t) => `
        <div class="col-sm-6 col-lg-3">
          <div class="vca-staff-card">
            ${
              t.photo
                ? `<img src="${escapeHtml(t.photo)}" alt="${escapeHtml(t.role)}" class="vca-staff-photo" loading="lazy">`
                : `<div class="vca-placeholder-avatar"><i class="bi bi-person-badge"></i><span class="fs-6 fw-semibold mt-1">Photo Placeholder</span></div>`
            }
            <div class="p-3">
              ${t.isPlaceholder ? '<span class="vca-editable-tag mb-2">Editable Placeholder</span>' : ''}
              <h3 class="h6 fw-bold mb-1">${escapeHtml(t.name)}</h3>
              <p class="text-primary small fw-semibold mb-1">${escapeHtml(t.role)}</p>
              <p class="text-secondary small mb-0">${escapeHtml(t.qualification)}</p>
            </div>
          </div>
        </div>`
      )
      .join('');
  }

  // Render Gallery & Filter
  const galleryGrid = document.getElementById('galleryGrid');
  const filterButtons = document.querySelectorAll('.vca-filter-btn');
  function renderGallery(filter) {
    if (!galleryGrid) return;
    const items = filter === 'all' ? cfg.gallery : cfg.gallery.filter((g) => g.category === filter);
    galleryGrid.innerHTML = items
      .map(
        (g) => `
        <div class="col-sm-6 col-lg-3">
          <div class="vca-gallery-item" data-src="${escapeHtml(g.src)}" data-title="${escapeHtml(g.title)}">
            <img src="${escapeHtml(g.src)}" alt="${escapeHtml(g.title)}" loading="lazy">
            <div class="vca-gallery-caption d-flex justify-content-between align-items-center">
              <span class="text-truncate">${escapeHtml(g.title)}</span>
              <i class="bi bi-arrows-fullscreen text-primary ms-2"></i>
            </div>
          </div>
        </div>`
      )
      .join('');

    galleryGrid.querySelectorAll('.vca-gallery-item').forEach((card) => {
      card.addEventListener('click', () => {
        const modalImg = document.getElementById('lightboxImg');
        const modalTitle = document.getElementById('lightboxTitle');
        if (modalImg && modalTitle) {
          modalImg.src = card.dataset.src;
          modalTitle.textContent = card.dataset.title;
          const modal = new bootstrap.Modal(document.getElementById('galleryLightboxModal'));
          modal.show();
        }
      });
    });
  }

  renderGallery('all');
  filterButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      filterButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      renderGallery(btn.dataset.filter || 'all');
    });
  });

  // Admission Enquiry Form Submission to Real Backend API
  const enquiryForm = document.getElementById('admissionEnquiryForm');
  const enquiryAlert = document.getElementById('enquiryAlert');
  const submitBtn = document.getElementById('enquirySubmitBtn');

  if (enquiryForm) {
    enquiryForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!enquiryForm.checkValidity()) {
        enquiryForm.classList.add('was-validated');
        return;
      }

      const payload = {
        studentName: document.getElementById('studentName').value.trim(),
        parentName: document.getElementById('parentName').value.trim(),
        mobileNumber: document.getElementById('mobileNumber').value.trim(),
        classApplying: document.getElementById('classApplying').value,
        message: document.getElementById('enquiryMessage').value.trim(),
      };

      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Submitting...';
      enquiryAlert.classList.add('d-none');

      try {
        const res = await fetch('/api/public/enquiries', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not submit enquiry.');

        const waMsg = `Hello Virat Children Academy, I just submitted an admission enquiry for ${payload.studentName} (${payload.classApplying}). Parent: ${payload.parentName}, Mobile: ${payload.mobileNumber}.`;
        const waUrl = `https://wa.me/${cfg.whatsappNumber}?text=${encodeURIComponent(waMsg)}`;

        enquiryAlert.className = 'alert alert-success mt-3';
        enquiryAlert.innerHTML = `
          <div class="fw-bold mb-1"><i class="bi bi-check-circle-fill me-1"></i>Enquiry Submitted (Ref #${data.enquiryId})</div>
          <div class="small mb-2">${escapeHtml(data.message)}</div>
          <a href="${waUrl}" target="_blank" rel="noopener" class="btn btn-sm btn-success">
            <i class="bi bi-whatsapp me-1"></i>Also Message School on WhatsApp
          </a>`;
        enquiryAlert.classList.remove('d-none');
        enquiryForm.reset();
        enquiryForm.classList.remove('was-validated');
      } catch (err) {
        enquiryAlert.className = 'alert alert-danger mt-3';
        enquiryAlert.textContent = err.message;
        enquiryAlert.classList.remove('d-none');
      } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<i class="bi bi-send-fill me-2"></i>Submit Enquiry';
      }
    });
  }

  // Scroll Reveal Observer
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('revealed');
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12 }
  );
  document.querySelectorAll('.reveal-on-scroll').forEach((el) => observer.observe(el));

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
});
