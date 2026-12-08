import { json, jsonError } from "../utils.js";
import { resolveEventAccess } from "./getEvent.js";
import { microsoftConfigured } from "../security/microsoft.js";

const postLimit = 5;
const windowMs = 60_000;

export async function discussion(request, env) {
	if (!["GET", "POST"].includes(request.method)) return jsonError("Method not allowed", 405);
	if (!env.DISCUSSIONS || !microsoftConfigured(env)) return jsonError("Discussions are unavailable", 503);

	try {
		const { id, user, userId, error } = await resolveEventAccess(request, env);
		if (error) return error;

		if (request.method === "GET") {
			const { results } = await env.DISCUSSIONS.prepare(
				"SELECT id, username, created_at AS createdAt, text FROM discussion_messages WHERE event_id = ? ORDER BY id"
			).bind(id).all();
			const response = json({ messages: results });
			response.headers.set("Cache-Control", "no-store");
			return response;
		}

		if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
			return jsonError("Send the message as JSON", 415);
		}
		const body = await request.json().catch(() => null);
		const text = typeof body?.text === "string" ? body.text.trim() : "";
		if (!text || Array.from(text).length > 500) {
			return jsonError("Enter a message between 1 and 500 characters");
		}

		const username = user.username && !user.username.includes("@") ? user.username : "Campus Pulse user";
		const now = Date.now();
		// One SQL write checks the rolling limit and inserts the post atomically.
		const result = await env.DISCUSSIONS.prepare(`
			INSERT INTO discussion_messages (event_id, user_id, username, created_at, text)
			SELECT ?, ?, ?, ?, ?
			WHERE (SELECT COUNT(*) FROM discussion_messages WHERE user_id = ? AND created_at > ?) < ?
		`).bind(id, userId, username, now, text, userId, now - windowMs, postLimit).run();
		if (!result.meta.changes) return jsonError("You can post up to 5 messages per minute. Try again shortly.", 429);
		return json({ success: true }, 201);
	} catch (error) {
		console.error("Discussion request failed", error);
		return jsonError("Discussions are temporarily unavailable", 503);
	}
}
