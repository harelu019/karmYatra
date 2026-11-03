import { isDesktopApp } from "./runtime";

type FileFilter = { name: string; extensions: string[] };

export async function saveTextFile(
  filename: string,
  contents: string,
  filter: FileFilter,
  mimeType = "application/json;charset=utf-8",
): Promise<boolean> {
  if (isDesktopApp()) {
    const [{ save }, { writeTextFile }] = await Promise.all([
      import("@tauri-apps/plugin-dialog"),
      import("@tauri-apps/plugin-fs"),
    ]);
    const path = await save({
      title: `Save ${filter.name}`,
      defaultPath: filename,
      filters: [filter],
    });
    if (!path) return false;
    await writeTextFile(path, contents);
    return true;
  }

  const url = URL.createObjectURL(new Blob([contents], { type: mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.hidden = true;
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return true;
}

/** Uses native file selection in Tauri and a temporary, user-initiated input on the web. */
export async function readTextFileFromUser(
  accept: string,
  filter: FileFilter,
): Promise<string | null> {
  const file = await readTextDocumentFromUser(accept, filter);
  return file?.text ?? null;
}

export async function readTextDocumentFromUser(
  accept: string,
  filter: FileFilter,
): Promise<{ name: string; text: string } | null> {
  if (isDesktopApp()) {
    const [{ open }, { readTextFile }] = await Promise.all([
      import("@tauri-apps/plugin-dialog"),
      import("@tauri-apps/plugin-fs"),
    ]);
    const path = await open({
      title: `Choose ${filter.name}`,
      multiple: false,
      directory: false,
      filters: [filter],
    });
    if (!path || Array.isArray(path)) return null;
    const parts = path.split(/[\\/]/).filter(Boolean);
    return { name: parts[parts.length - 1] || filter.name, text: await readTextFile(path) };
  }

  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.hidden = true;
    document.body.appendChild(input);
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      try {
        resolve(file ? { name: file.name, text: await file.text() } : null);
      } catch (error) {
        reject(error);
      } finally {
        input.remove();
      }
    }, { once: true });
    input.addEventListener("cancel", () => {
      input.remove();
      resolve(null);
    }, { once: true });
    input.click();
  });
}
