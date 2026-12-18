import { projectSchema, type Project } from "./project";
import type { DesignId } from "@annual/shared";

export type Summary = {
  id: string;
  title: string;
  updatedAt: number;
  revision?: string;
  slidesCount: number;
  design?: DesignId;
};
let connection: Promise<IDBDatabase> | undefined;
function open() {
  return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("cuestage-local", 2);
    request.onupgradeneeded = () => {
      for (const name of ["drafts", "summaries"]) {
        if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close();
        connection = undefined;
      };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Закройте старую вкладку редактора и обновите страницу"));
  }));
}
const namespace = (login: string) => login || "@local";
const key = (login: string, id: string) => (!login && id === "current" ? "current" : [namespace(login), id]);

export async function listDrafts(login: string): Promise<Summary[]> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("summaries", "readonly");
    const req = tx
      .objectStore("summaries")
      .getAll(IDBKeyRange.bound([namespace(login)], [namespace(login), []]));
    tx.onabort = () => reject(tx.error);
    tx.oncomplete = () => resolve((req.result as Summary[]).sort((a, b) => b.updatedAt - a.updatedAt));
  });
}
// One cursor per open editor. Queue its own writes so only another editor
// (or a deletion) can cause a revision mismatch inside the transaction.
export function draftSession(login: string, initialId: string) {
  let id = initialId;
  let revision: string | number | undefined;
  let pending = Promise.resolve();
  async function read() {
    const db = await open();
    return new Promise<Project | undefined>((resolve, reject) => {
      const tx = db.transaction(["drafts", "summaries"], "readonly");
      const req = tx.objectStore("drafts").get(key(login, id));
      const summary = tx.objectStore("summaries").get([namespace(login), id]);
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => {
        revision = summary.result?.revision ?? summary.result?.updatedAt;
        if (!req.result) return resolve(undefined);
        const result = projectSchema.safeParse(req.result);
        if (result.success) resolve(result.data);
        else reject(new Error("Не удалось открыть локальный проект"));
      };
    });
  }
  async function write(project: Project) {
    project = projectSchema.parse(project);
    const db = await open();
    const next = crypto.randomUUID();
    return new Promise<string>((resolve, reject) => {
      const tx = db.transaction(["drafts", "summaries"], "readwrite");
      const summaries = tx.objectStore("summaries");
      const current = summaries.get([namespace(login), id]);
      let target = id;
      current.onsuccess = () => {
        if ((current.result?.revision ?? current.result?.updatedAt) !== revision)
          target = crypto.randomUUID();
        const summary: Summary = {
          id: target, title: project.title, slidesCount: project.slides.length,
          design: project.design, updatedAt: Date.now(), revision: next,
        };
        tx.objectStore("drafts").put(project, key(login, target));
        summaries.put(summary, [namespace(login), target]);
      };
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => {
        id = target;
        revision = next;
        resolve(id);
      };
    });
  }
  function save(project: Project) {
    const result = pending.then(() => write(project));
    pending = result.then(() => {}, () => {});
    return result;
  }
  return { read, save };
}

export async function draft(save?: Project, login = "", id = "current") {
  const session = draftSession(login, id);
  if (!save) return session.read();
  await session.save(save);
}

export async function removeDraft(login: string, id: string) {
  const db = await open();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["drafts", "summaries"], "readwrite");
    tx.objectStore("drafts").delete(key(login, id));
    tx.objectStore("summaries").delete([namespace(login), id]);
    tx.onabort = () => reject(tx.error);
    tx.oncomplete = () => resolve();
  });
}
