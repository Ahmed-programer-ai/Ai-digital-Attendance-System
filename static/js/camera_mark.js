// camera_mark.js
const startMarkBtn = document.getElementById("startMarkBtn");
const stopMarkBtn = document.getElementById("stopMarkBtn");
const markVideo = document.getElementById("markVideo");
const markStatus = document.getElementById("markStatus");
const recognizedList = document.getElementById("recognizedList");

const MIN_STUDENTS_REQUIRED = 1;   // allow 1 or more students per session

let markStream = null;
let markInterval = null;
let recognizedIds = new Set();   // UI de-duplication only

// ── Start camera ───────────────────────────────────────────────────────────
startMarkBtn.addEventListener("click", async () => {
  startMarkBtn.disabled = true;
  stopMarkBtn.disabled = false;
  recognizedIds.clear();
  updateMinStudentsUI(0);

  try {
    await fetch("/start_session", { method: "POST" });
  } catch (err) {
    console.error("start_session error:", err);
  }

  try {
    markStream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
    markVideo.srcObject = markStream;
    await markVideo.play();
    markStatus.innerText = "Scanning…";
    markInterval = setInterval(captureAndRecognize, 1200);
  } catch (err) {
    alert("Camera error: " + err.message);
    await endSession(true);
    startMarkBtn.disabled = false;
    stopMarkBtn.disabled = true;
  }
});

// ── Stop camera ────────────────────────────────────────────────────────────
stopMarkBtn.addEventListener("click", async () => {
  if (recognizedIds.size < MIN_STUDENTS_REQUIRED) {
    showMinStudentsWarning(recognizedIds.size);
    return;
  }
  stopMarkBtn.disabled = true;
  await endSession(false);
  startMarkBtn.disabled = false;
});

// ── Force-stop (bypasses minimum check) ───────────────────────────────────
async function forceStop() {
  await endSession(false);
  startMarkBtn.disabled = false;
  stopMarkBtn.disabled = true;
  const warn = document.getElementById("minStudentsWarn");
  if (warn) warn.remove();
}

// ── Minimum students warning ───────────────────────────────────────────────
function showMinStudentsWarning(currentCount) {
  const existing = document.getElementById("minStudentsWarn");
  if (existing) existing.remove();

  const box = document.createElement("div");
  box.id = "minStudentsWarn";
  box.style.cssText = `
    margin-top:0.85rem;
    padding:0.9rem 1.1rem;
    border-radius:10px;
    border:1px solid rgba(255,184,0,0.45);
    background:rgba(255,184,0,0.08);
    font-family:var(--font-mono);
    font-size:0.78rem;
    color:#ffb800;
    animation: fadeUp 0.3s ease both;
  `;
  box.innerHTML = `
    <div style="font-weight:700;margin-bottom:0.35rem;">⚠ Multi-Student Requirement</div>
    <div>Only <strong>${currentCount}</strong> student${currentCount === 1 ? "" : "s"} recognised so far.
         At least <strong>${MIN_STUDENTS_REQUIRED}</strong> are required to end the session.</div>
    <div style="display:flex;gap:0.65rem;margin-top:0.75rem;flex-wrap:wrap;">
      <button onclick="document.getElementById('minStudentsWarn').remove()"
        style="padding:0.35rem 0.85rem;border-radius:8px;border:1px solid rgba(255,184,0,0.4);
               background:transparent;color:#ffb800;font-family:var(--font-mono);font-size:0.72rem;cursor:pointer;">
        Continue Scanning
      </button>
      <button onclick="forceStop()"
        style="padding:0.35rem 0.85rem;border-radius:8px;border:1px solid rgba(255,61,90,0.4);
               background:rgba(255,61,90,0.08);color:#ff3d5a;font-family:var(--font-mono);font-size:0.72rem;cursor:pointer;">
        End Anyway (${currentCount} student${currentCount === 1 ? "" : "s"})
      </button>
    </div>
  `;
  markStatus.parentNode.insertBefore(box, markStatus.nextSibling);
}

// ── Update the "X / MIN required" progress indicator ──────────────────────
function updateMinStudentsUI(count) {
  const indicator = document.getElementById("minStudentsIndicator");
  if (!indicator) return;
  const pct = Math.min(100, (count / MIN_STUDENTS_REQUIRED) * 100);
  indicator.querySelector(".msi-fill").style.width = pct + "%";
  const label = indicator.querySelector(".msi-label");
  if (count >= MIN_STUDENTS_REQUIRED) {
    label.textContent = `✓ ${count} student${count !== 1 ? "s" : ""} recognised — ready to stop`;
    label.style.color = "var(--green)";
    indicator.querySelector(".msi-fill").style.background = "var(--green)";
  } else {
    label.textContent = `${count} / ${MIN_STUDENTS_REQUIRED} student required`;
    label.style.color = "var(--amber)";
    indicator.querySelector(".msi-fill").style.background =
      "linear-gradient(90deg, var(--amber), var(--cyan))";
  }
}

// ── Tear down camera + end backend session ─────────────────────────────────
async function endSession(cancelled) {
  if (markInterval) { clearInterval(markInterval); markInterval = null; }
  if (markStream) { markStream.getTracks().forEach(t => t.stop()); markStream = null; }

  if (cancelled) {
    try { await fetch("/end_session", { method: "POST" }); } catch (_) {}
    markStatus.innerText = "Session cancelled.";
    return;
  }

  markStatus.innerText = "Stopping… saving attendance";

  try {
    const res = await fetch("/end_session", { method: "POST" });
    const data = await res.json();

    // Mark all list items with saved / incomplete badges
    markAllRecognizedItems(data.students || [], data.already_today || []);

    if (data.saved > 0) {
      markStatus.innerText =
        `✅ Session ended — ${data.saved} student(s) met tracking rule and saved: ${data.students.join(", ")}`;
    } else {
      markStatus.innerText = "Session ended — no students matched full session criteria.";
    }
  } catch (err) {
    console.error("end_session error:", err);
    markStatus.innerText = "Session ended (server error while saving).";
  }
}

// ── Badge each recognised list item after session ends ─────────────────────
function markAllRecognizedItems(savedNames, alreadyNames) {
  const items = recognizedList.querySelectorAll(".rec-item");
  items.forEach(item => {
    const nameEl = item.querySelector(".rec-name");
    if (!nameEl) return;
    const name = nameEl.textContent.trim();
    
    const old = item.querySelector(".rec-badge");
    if (old) old.remove();
    
    const badge = document.createElement("span");
    badge.className = "rec-badge";
    
    if (savedNames.includes(name)) {
      badge.style.cssText = "margin-left:auto;padding:0.15rem 0.55rem;border-radius:999px;font-family:var(--font-mono);font-size:0.62rem;font-weight:600;background:var(--green-dim);color:var(--green);border:1px solid rgba(0,255,157,0.3);";
      badge.textContent = "SAVED";
    } else if (alreadyNames && alreadyNames.includes(name)) {
      badge.style.cssText = "margin-left:auto;padding:0.15rem 0.55rem;border-radius:999px;font-family:var(--font-mono);font-size:0.62rem;font-weight:600;background:rgba(255,184,0,0.12);color:var(--amber);border:1px solid rgba(255,184,0,0.3);";
      badge.textContent = "ALREADY TODAY";
    } else {
      // If they were detected but not saved in backend final list, they didn't complete the full session
      badge.style.cssText = "margin-left:auto;padding:0.15rem 0.55rem;border-radius:999px;font-family:var(--font-mono);font-size:0.62rem;font-weight:600;background:rgba(255,61,90,0.12);color:var(--red);border:1px solid rgba(255,61,90,0.3);";
      badge.textContent = "INCOMPLETE";
    }
    item.appendChild(badge);
  });
}

// ── Safety net: end session on tab close ───────────────────────────────────
window.addEventListener("beforeunload", () => {
  navigator.sendBeacon("/end_session");
});

// ── Per-frame recognition ──────────────────────────────────────────────────
async function captureAndRecognize() {
  const canvas = document.createElement("canvas");
  canvas.width = markVideo.videoWidth || 640;
  canvas.height = markVideo.videoHeight || 480;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(markVideo, 0, 0, canvas.width, canvas.height);

  const blob = await new Promise(r => canvas.toBlob(r, "image/jpeg", 0.85));
  const fd = new FormData();
  fd.append("image", blob, "snap.jpg");

  try {
    const res = await fetch("/recognize_face", { method: "POST", body: fd });
    const j = await res.json();

    if (j.recognized) {
      const conf = Math.round(j.confidence * 100);
      if (!recognizedIds.has(j.student_id)) {
        recognizedIds.add(j.student_id);
        markStatus.innerText = `👤 New tracking: ${j.name} (${conf}% conf)`;
        const li = document.createElement("li");
        li.className = "list-group-item";
        li.dataset.studentId = j.student_id;
        li.innerText = `${j.name} — first seen ${new Date().toLocaleTimeString()}`;
        recognizedList.prepend(li);
        updateMinStudentsUI(recognizedIds.size);
      } else {
        markStatus.innerText = `👤 Tracking ${j.name} (${conf}% conf)…`;
      }
    } else if (j.error === "no_active_session") {
      clearInterval(markInterval);
      markStatus.innerText = "Session no longer active.";
    } else {
      markStatus.innerText = j.error ? `Not recognised: ${j.error}` : "No face detected";
    }
  } catch (err) {
    console.error("recognize error:", err);
  }
}