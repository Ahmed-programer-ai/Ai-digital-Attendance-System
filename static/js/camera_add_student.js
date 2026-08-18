// camera_add_student.js
const saveInfoBtn = document.getElementById("saveInfoBtn");
const startCaptureBtn = document.getElementById("startCaptureBtn");
const addStudentBtn = document.getElementById("addStudentBtn");
const video = document.getElementById("video");
const captureStatus = document.getElementById("captureStatus");
const progressBar = document.getElementById("progressBar");
const uploadStatus = document.getElementById("uploadStatus");

let student_id = null;
let captured = 0;
const maxImages = 50;
let images = [];
let stream = null;

// ── Step 1: Save student info ──────────────────────────────────────────────
document.getElementById("studentForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  saveInfoBtn.disabled = true;
  saveInfoBtn.textContent = "Saving…";

  const res = await fetch("/add_student", { method: "POST", body: fd });
  if (!res.ok) {
    alert("Failed to save student info");
    saveInfoBtn.disabled = false;
    saveInfoBtn.textContent = "Save Info";
    return;
  }
  const j = await res.json();
  student_id = j.student_id;
  saveInfoBtn.textContent = "✓ Saved";
  startCaptureBtn.disabled = false;
  showToast("Student info saved — open camera to capture face.", "cyan");
});

// ── Step 2: Start camera & capture ────────────────────────────────────────
startCaptureBtn.addEventListener("click", async () => {
  startCaptureBtn.disabled = true;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
    video.srcObject = stream;
    await video.play();
    captureImagesLoop();
  } catch (err) {
    alert("Camera access error: " + err.message);
    startCaptureBtn.disabled = false;
  }
});

// ── Capture loop with mid-point duplicate check ───────────────────────────
async function captureImagesLoop() {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth || 640;
  canvas.height = video.videoHeight || 480;
  const ctx = canvas.getContext("2d");

  // ── Phase 1: capture first 5 images and run duplicate check ──
  while (captured < 5) {
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(res => canvas.toBlob(res, "image/jpeg", 0.9));
    images.push(blob);
    captured++;
    captureStatus.innerText = `Captured ${captured} / ${maxImages}`;
    progressBar.style.width = `${(captured / maxImages) * 100}%`;
    await new Promise(r => setTimeout(r, 200));
  }

  // ── Duplicate check after first 5 frames ─────────────────────
  uploadStatus.innerText = "Checking for duplicates…";
  const checkForm = new FormData();
  checkForm.append("student_id", student_id);
  checkForm.append("image", images[2], "check.jpg");   // use middle frame

  try {
    const chkRes = await fetch("/check_duplicate_face", { method: "POST", body: checkForm });
    const chkData = await chkRes.json();

    if (chkData.duplicate) {
      // Rollback: delete the newly-created student record and dataset folder
      await fetch(`/students/${student_id}`, { method: "DELETE" });

      // Stop camera
      if (stream) stream.getTracks().forEach(t => t.stop());

      // Show rejection UI
      showDuplicateError(chkData.student_name, chkData.student_id);
      uploadStatus.innerText = "";
      captureStatus.innerText = "Registration cancelled.";
      progressBar.style.width = "0%";
      document.getElementById("cameraWrap").classList.remove("scanning");
      return;
    }
  } catch (err) {
    console.error("Duplicate check error:", err);
    // Non-fatal: continue capture if check fails
  }

  uploadStatus.innerText = "No duplicate found — continuing…";

  // ── Phase 2: capture remaining images ────────────────────────
  while (captured < maxImages) {
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(res => canvas.toBlob(res, "image/jpeg", 0.9));
    images.push(blob);
    captured++;
    captureStatus.innerText = `Captured ${captured} / ${maxImages}`;
    progressBar.style.width = `${(captured / maxImages) * 100}%`;
    await new Promise(r => setTimeout(r, 200));
  }

  // ── Upload all images ─────────────────────────────────────────
  uploadStatus.innerText = "Uploading images…";
  const form = new FormData();
  form.append("student_id", student_id);
  images.forEach((b, i) => form.append("images[]", b, `img_${i}.jpg`));
  const resp = await fetch("/upload_face", { method: "POST", body: form });

  if (resp.ok) {
    uploadStatus.innerText = "✓ Upload complete";
    addStudentBtn.disabled = false;
    showToast("Face data captured successfully!", "green");
  } else {
    uploadStatus.innerText = "Upload failed";
    alert("Upload failed");
  }

  // Stop camera
  if (stream) stream.getTracks().forEach(t => t.stop());
  document.getElementById("cameraWrap").classList.remove("scanning");
}

// ── Step 3: Finish ─────────────────────────────────────────────────────────
addStudentBtn.addEventListener("click", () => {
  window.location.href = "/students_page";
});

// ── Duplicate rejection UI ─────────────────────────────────────────────────
function showDuplicateError(existingName, existingSid) {
  // Remove old error if any
  const old = document.getElementById("duplicateError");
  if (old) old.remove();

  const box = document.createElement("div");
  box.id = "duplicateError";
  box.style.cssText = `
    margin-top: 1.25rem;
    padding: 1.1rem 1.25rem;
    border-radius: 10px;
    border: 1px solid rgba(255,61,90,0.45);
    background: rgba(255,61,90,0.10);
    font-family: var(--font-mono);
    font-size: 0.8rem;
    color: #ff3d5a;
    animation: fadeUp 0.35s ease both;
  `;
  box.innerHTML = `
    <div style="font-weight:700;font-size:0.88rem;margin-bottom:0.4rem;">⚠ Duplicate Face Detected</div>
    <div>This face already matches <strong>${existingName}</strong> (ID #${existingSid}) in the system.</div>
    <div style="margin-top:0.55rem;color:var(--text-muted);">Registration has been cancelled. Each person may only enroll once.</div>
    <a href="/student_profile/${existingSid}" style="display:inline-block;margin-top:0.75rem;color:var(--cyan);text-decoration:none;font-size:0.75rem;">→ View existing profile</a>
  `;

  // Append inside the form card
  document.querySelector(".action-row").after(box);

  // Re-enable save form so user can go back
  saveInfoBtn.disabled = false;
  saveInfoBtn.textContent = "Save Info";
  startCaptureBtn.disabled = true;
}

// ── Toast helper ────────────────────────────────────────────────────────────
function showToast(msg, color = "cyan") {
  const t = document.createElement("div");
  t.style.cssText = `
    position:fixed; bottom:2rem; right:2rem; z-index:9999;
    padding:0.75rem 1.25rem;
    background:var(--bg2);
    border:1px solid var(--border-hot);
    border-radius:10px;
    font-family:var(--font-mono);
    font-size:0.78rem;
    color:var(--${color});
    box-shadow:0 0 24px rgba(0,212,255,0.2);
    animation:fadeUp 0.3s ease both;
  `;
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}
