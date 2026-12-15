/**
 * index.js
 * API entrypoint for Cloudflare Workers
 *
 * - Run `npm run dev` in your terminal to start a development server
 * - Open a browser tab at http://localhost:8787/ to see your worker in action
 * - Run `npm run deploy` to publish your worker
 *
 * Learn more at https://developers.cloudflare.com/workers/
 * API URL: https://campus-pulse-worker.vindictivity.workers.dev/api
 */

import { createEvent } from "./endpoints/createEvent.js";
import { deleteEvent } from "./endpoints/deleteEvent.js";
import { demoLogin } from "./endpoints/demoLogin.js";
import { discussion } from "./endpoints/discussion.js";
import { getEvent } from "./endpoints/getEvent.js";
import { getEvents } from "./endpoints/getEvents.js";
import { getInterests } from "./endpoints/getInterests.js";
import { getUser } from "./endpoints/getUser.js";
import { getUserId } from "./endpoints/getUserId.js";
import { login } from "./endpoints/login.js";
import { logout } from "./endpoints/logout.js";
import { toggleOrganizer } from "./endpoints/toggleOrganizer.js";
import { signup } from "./endpoints/signup.js";
import { updateAvatar } from "./endpoints/updateAvatar.js";
import { updateInterests } from "./endpoints/updateInterests.js";
import { updateUsername } from "./endpoints/updateUsername.js";
import { user } from "./endpoints/user.js";


const corsDefaults = {
	"Access-Control-Allow-Methods": "DELETE, GET, POST, OPTIONS",
	"Access-Control-Allow-Headers": "Content-Type",
	"Access-Control-Allow-Credentials": "true",
	"Vary": "Origin"
}


export default {
	async fetch(request, env) {
		const corsHeaders = {
			...corsDefaults,
			"Access-Control-Allow-Origin": env.FRONTEND_ORIGIN || "https://dzambrano-dev.github.io"
		};
		// Handle browser preflight request (OPTIONS)
		if (request.method === "OPTIONS") {
			return new Response(null, { status: 204, headers: corsHeaders });
		}

		// Parse the request URL to find the route
		const url = new URL(request.url);

		// Serve R2 assets
		if (url.pathname.startsWith("/assets/")) return handleAsset(request, env);

		// Route each request to the appropriate handler
		// Unknown routes return 404
		const respond = response => addCors(response, corsHeaders);
		switch (url.pathname) {
			case "/api/create-event": return respond(await createEvent(request, env));
			case "/api/delete-event": return respond(await deleteEvent(request, env));
			case "/api/demo-login": return respond(await demoLogin(request, env));
			case "/api/discussion": return respond(await discussion(request, env));
			case "/api/get-event": return respond(await getEvent(request, env));
			case "/api/get-events": return respond(await getEvents(request, env));
			case "/api/get-interests": return respond(await getInterests(request, env));
			case "/api/get-user": return respond(await getUser(request, env));
			case "/api/get-user-id": return respond(await getUserId(request, env));
			case "/api/login": return respond(await login(request, env));
			case "/api/logout": return respond(await logout(request, env));
			case "/api/signup": return respond(await signup(request, env));
			case "/api/toggle-organizer": return respond(await toggleOrganizer(request, env));
			case "/api/user": return respond(await user(request, env));
			case "/api/update-avatar": return respond(await updateAvatar(request, env));
			case "/api/update-interests": return respond(await updateInterests(request, env));
			case "/api/update-username": return respond(await updateUsername(request, env));
			case "/api/health": return respond(Response.json({ status: "OK" }));  // Used to check if API is alive

			default: return new Response("Not Found", { status: 404, headers: corsHeaders });
		}
	},
};

// Add CORS headers to a response
function addCors(response, corsHeaders) {
	const headers = new Headers(response.headers);

	// Attach all defined CORS headers
	for (const [k, v] of Object.entries(corsHeaders)) {
		headers.set(k, v);
	}

	// Return a new response with updated headers
	return new Response(response.body, {
		status: response.status,
		headers: headers
	});
}

// Fetch an asset
async function handleAsset(request, env) {
	const url = new URL(request.url);
	const key = url.pathname.replace("/assets/", "");
	const object = await env.ASSETS.get(key);

	if (!object) {
		return new Response("Not Found", { status: 404 });
	}

	return new Response(object.body, {
		headers: {
			"Content-Type": object.httpMetadata?.contentType || "image/webp",
			"Cache-Control": "public, max-age=31536000"
		}
	});
}
