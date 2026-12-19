import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { files, photoRequests, photoShots } from "@/db/schema";
import { AccessError, batchPageAccess, type CurrentUser } from "./access";
import { imageTypeOf } from "./avatar-model";
import { groupOf, groupPropertyOf } from "./board-model";
import { addComment } from "./comments";
import { getDatabase } from "./databases";
import { isSubitemRow } from "./db-model";
import { copyText } from "./grid-model";
import { can } from "./permissions";
import { storage } from "./storage";
import { t } from "./teksten";

export const newShot = z.object({
  boardId: z.uuid(), title: z.string().trim().min(1).max(160), rowIds: z.array(z.uuid()).min(2).max(50),
});
export const shotRef = z.object({ boardId: z.uuid(), shotId: z.uuid() });
export const linkShot = shotRef.extend({
  sourceUrl: z.url({ protocol: /^https$/ }).max(1800).refine(s => /^https:\/\//i.test(s)).optional(),
  imageBase64: z.string().min(1).max(14000000).optional(),
});

const denied = () => new AccessError(t("foto.fout"));

async function requests(user: CurrentUser, boardId: string, ids: string[]) {
  const [{ rows, board, schema, people, canEdit }, rights] = await Promise.all([
    getDatabase(user, boardId), batchPageAccess(user, ids),
  ]);
  if (!board) throw denied();
  const names = Object.fromEntries(people.map(p => [p.id, p.name]));
  const group = groupPropertyOf(schema);
  const fields = schema.properties.filter(p => p.id !== group?.id &&
    ["text", "person", "date", "email", "status", "number", "select", "multiSelect"].includes(p.type));
  const result = new Map<string, { id: string; title: string; editable: boolean; details: { name: string; value: string }[] }>();
  for (const row of rows) {
    const level = rights.get(row.id);
    if (!level || isSubitemRow(schema, row.props)) continue;
    const g = groupOf(schema, row.props);
    if (!group?.options?.some(o => o.id === g && !o.archive)) continue;
    result.set(row.id, {
      id: row.id, title: row.title, editable: canEdit && can.edit(level) && !board.readOnlyGroups.includes(g),
      details: fields.flatMap(p => {
        const value = copyText(p, row.props[p.id], names);
        return value ? [{ name: p.name, value }] : [];
      }),
    });
  }
  return result;
}

export async function createShot(user: CurrentUser, input: z.infer<typeof newShot>) {
  const { boardId, rowIds, title } = newShot.parse(input);
  const items = await requests(user, boardId, rowIds);
  if (new Set(rowIds).size !== rowIds.length || rowIds.some(id => !items.get(id)?.editable)) throw denied();
  return db.transaction(async tx => {
    const [shot] = await tx.insert(photoShots).values({ boardId, title }).returning({ id: photoShots.id });
    await tx.insert(photoRequests).values(rowIds.map(rowId => ({ shotId: shot.id, rowId })));
    return shot;
  });
}

export async function listShots(user: CurrentUser, boardId: string, shotId?: string) {
  const entries = await db.select({ shot: photoShots, rowId: photoRequests.rowId, fileId: photoRequests.fileId })
    .from(photoShots).innerJoin(photoRequests, eq(photoRequests.shotId, photoShots.id))
    .where(and(eq(photoShots.boardId, boardId), shotId ? eq(photoShots.id, shotId) : undefined))
    .orderBy(asc(photoShots.createdAt));
  const items = await requests(user, boardId, entries.map(e => e.rowId));
  // Ook de opnamenaam kan iets over een afgeschermde aanvraag zeggen.
  const groups = new Map<string, typeof entries>();
  for (const entry of entries) {
    const group = groups.get(entry.shot.id) ?? [];
    group.push(entry);
    groups.set(entry.shot.id, group);
  }
  return [...groups.values()].flatMap(group => {
    const shot = group[0].shot;
    const requests = group.flatMap(({ rowId, fileId }) => {
      const row = items.get(rowId);
      return row ? [{ ...row, url: fileId ? "/api/files/" + fileId : shot.sourceUrl }] : [];
    });
    if (requests.length !== group.length) return [];
    return [{ id: shot.id, title: shot.title, linked: !!shot.linkedAt, editable: requests.every(r => r.editable), requests }];
  });
}

export type Shot = Awaited<ReturnType<typeof listShots>>[number];

async function editableShot(user: CurrentUser, input: z.infer<typeof shotRef>) {
  const { boardId, shotId } = shotRef.parse(input);
  const [shot] = await listShots(user, boardId, shotId);
  if (!shot?.editable || shot.linked) throw denied();
  return shot;
}

export async function cancelShot(user: CurrentUser, input: z.infer<typeof shotRef>) {
  const shot = await editableShot(user, input);
  const [removed] = await db.delete(photoShots).where(and(eq(photoShots.id, shot.id), isNull(photoShots.linkedAt))).returning({ id: photoShots.id });
  if (!removed) throw denied();
  return removed;
}

export async function finishShot(user: CurrentUser, input: z.infer<typeof linkShot>, upload?: File) {
  const data = linkShot.parse(input);
  const shot = await editableShot(user, data);
  const bytes = upload ? Buffer.from(await upload.arrayBuffer()) : data.imageBase64 ? Buffer.from(data.imageBase64, "base64") : null;
  const type = bytes && imageTypeOf(bytes);
  if (!!data.sourceUrl === !!bytes || (bytes && (!type || bytes.length > 10 * 1024 ** 2))) throw new AccessError(t("foto.bestand"));
  const file = bytes && type ? {
    name: "bronfoto." + type.split("/")[1], contentType: type, size: bytes.length, uploadedBy: user.id,
    storageKey: await storage.put(bytes, type),
  } : null;
  const refs = new Map<string, string>();
  try {
    await db.transaction(async tx => {
      // Twee fotografen kunnen dezelfde opnamelijst open hebben. Koppel precies één keer.
      const linked = await tx.update(photoShots).set({ linkedAt: new Date(), sourceUrl: data.sourceUrl })
        .where(and(eq(photoShots.id, shot.id), isNull(photoShots.linkedAt))).returning({ id: photoShots.id });
      if (!linked.length) throw denied();
      if (!file) return;
      const copies = await tx.insert(files).values(shot.requests.map(r => ({ ...file, pageId: r.id })))
        .returning({ pageId: files.pageId, id: files.id });
      for (const copy of copies) {
        await tx.update(photoRequests).set({ fileId: copy.id })
          .where(and(eq(photoRequests.shotId, shot.id), eq(photoRequests.rowId, copy.pageId)));
        refs.set(copy.pageId, copy.id + "/" + file.name);
      }
    });
  } catch (error) {
    if (file) await storage.remove(file.storageKey).catch(() => {});
    throw error;
  }
  // Elke aanvrager krijgt alleen de eigen bijlage. Deel nooit de andere titels of de bundelnaam.
  const failedUpdates: string[] = [];
  for (const { id } of shot.requests) {
    const ref = refs.get(id) ?? data.sourceUrl;
    try {
      await addComment(user, id, { body: t("foto.update"), attachments: ref ? [ref] : [] });
    } catch { failedUpdates.push(id); }
  }
  return { linked: shot.requests.length, failedUpdates };
}
