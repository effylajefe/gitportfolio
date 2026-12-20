const form = document.querySelector(".access form");
const password = form.querySelector("input");
const status = form.querySelector('[role="status"]');
const button = form.querySelector("button");

function requestUnlock(worker, value) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timeout = setTimeout(() => {
      channel.port1.close();
      reject(new Error("Project access timed out"));
    }, 20_000);

    channel.port1.onmessage = (event) => {
      clearTimeout(timeout);
      channel.port1.close();
      resolve(event.data);
    };
    worker.postMessage({ type: "unlock-projects", password: value }, [channel.port2]);
  });
}

try {
  if (!window.isSecureContext || !("serviceWorker" in navigator)) {
    throw new Error("A secure context with service workers is required");
  }
  await navigator.serviceWorker.register(new URL("./project-worker.js", import.meta.url), { type: "module" });
  const { active } = await navigator.serviceWorker.ready;
  password.disabled = false;
  button.disabled = false;
  status.textContent = "";

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true;
    status.textContent = "Unlocking…";
    const value = password.value;
    password.value = "";

    try {
      const result = await requestUnlock(active, value);
      if (result.ok) {
        window.location.reload();
        return;
      }
      status.textContent = result.wrongPassword ? "Incorrect password." : "Could not open the project. Try again.";
    } catch {
      status.textContent = "Could not open the project. Try again.";
    }
    button.disabled = false;
    password.focus();
  });
} catch {
  status.textContent = "Project access is unavailable in this browser. Try opening the page in a current browser over HTTPS.";
}
