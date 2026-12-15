import { applyD1Migrations, env, fetchMock } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import worker from '../src/index.js';

const tenant = 'd175679b-acd3-4644-be82-af041982977a';
const audience = '10000000-0000-4000-8000-000000000001';
const spa = '7f6e2f9e-9c4a-4aab-88d0-e95ce724e9dc';
const firstOid = '20000000-0000-4000-8000-000000000001';
const secondOid = '20000000-0000-4000-8000-000000000002';
const issuer = `https://login.microsoftonline.com/${tenant}/v2.0`;
const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const encoder = new TextEncoder();
let keys;
let bindings;

function encode(bytes) {
	return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

async function proof(overrides = {}, key = keys.privateKey) {
	const claims = {
		ver: '2.0', tid: tenant, iss: issuer, aud: audience, azp: spa, oid: firstOid,
		scp: 'access_as_user', exp: Math.floor(Date.now() / 1000) + 300,
		preferred_username: 'existing@example.edu', name: 'Campus User',
		...overrides,
	};
	const header = encode(encoder.encode(JSON.stringify({ alg: 'RS256', kid: 'test' })));
	const body = encode(encoder.encode(JSON.stringify(claims)));
	const signingInput = `${header}.${body}`;
	const signature = await crypto.subtle.sign(algorithm, key, encoder.encode(signingInput));
	return `${signingInput}.${encode(new Uint8Array(signature))}`;
}

function api(path, { body, cookie, config = bindings } = {}) {
	const headers = {};
	if (body !== undefined) headers['Content-Type'] = 'application/json';
	if (cookie) headers.Cookie = cookie;
	return worker.fetch(new Request(`https://worker.example/api/${path}`, {
		method: body === undefined ? 'GET' : 'POST',
		headers,
		body: body === undefined ? undefined : JSON.stringify(body),
	}), config);
}

function cookieFrom(response) {
	return response.headers.get('Set-Cookie').split(';')[0];
}

beforeAll(async () => {
	bindings = { ...env, MICROSOFT_TENANT_ID: tenant, MICROSOFT_API_CLIENT_ID: audience, MICROSOFT_SPA_CLIENT_ID: spa };
	await applyD1Migrations(env.DISCUSSIONS, env.TEST_MIGRATIONS);
	keys = await crypto.subtle.generateKey({
		...algorithm, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]),
	}, true, ['sign', 'verify']);
	const jwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
	fetchMock.activate();
	fetchMock.disableNetConnect();
	fetchMock.get('https://login.microsoftonline.com')
		.intercept({ path: `/${tenant}/discovery/v2.0/keys` })
		.reply(200, { keys: [{ ...jwk, kid: 'test', use: 'sig', issuer }] }).persist();
});

describe('Campus Pulse Worker', () => {
	it('serves the health endpoint', async () => {
		expect(await (await api('health')).json()).toEqual({ status: 'OK' });
	});

	it('demo login is off by default, then signs in existing and new usernames', async () => {
		const off = { ...bindings, DEMO_MODE: 'false' };
		expect((await api('demo-login', { config: off })).status).toBe(404);
		expect((await api('demo-login', { body: { username: 'campuser' }, config: off })).status).toBe(404);

		const demo = { ...bindings, DEMO_MODE: 'true' };
		expect(await (await api('demo-login', { config: demo })).json()).toEqual({ enabled: true });
		expect((await api('demo-login', { body: { username: 'bad name!' }, config: demo })).status).toBe(400);

		const fresh = await api('demo-login', { body: { username: 'DemoUser1' }, config: demo });
		expect(await fresh.json()).toEqual({ status: 'needs_username', username: 'demouser1' });
		const avatar = 'data:image/webp;base64,AA==';
		const signup = await api('signup', { cookie: cookieFrom(fresh), body: { avatar, username: 'demouser1' } });
		expect(signup.status).toBe(200);
		expect((await (await api('user', { cookie: cookieFrom(signup) })).json()).username).toBe('demouser1');

		const again = await api('demo-login', { body: { username: 'demouser1' }, config: demo });
		expect(await again.json()).toEqual({ status: 'complete' });
		expect((await api('user', { cookie: cookieFrom(again) })).status).toBe(200);
	});

	it('rejects missing configuration and invalid Microsoft proofs', async () => {
		const body = { accessToken: await proof() };
		expect((await api('login', { body, config: { ...bindings, MICROSOFT_API_CLIENT_ID: '' } })).status).toBe(503);
		expect((await api('login', { body: { email: 'existing@example.edu' } })).status).toBe(401);
		for (const claims of [
			{ aud: spa }, { azp: audience }, { tid: audience }, { iss: 'https://invalid.example' },
			{ exp: 1 }, { nbf: 9_999_999_999 }, { scp: 'User.Read' }, { ver: '1.0' },
		]) {
			const response = await api('login', { body: { accessToken: await proof(claims) } });
			expect(response.status).toBe(401);
			expect(response.headers.has('Set-Cookie')).toBe(false);
		}
		const wrongKeys = await crypto.subtle.generateKey({
			...algorithm, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]),
		}, false, ['sign', 'verify']);
		expect((await api('login', { body: { accessToken: await proof({}, wrongKeys.privateKey) } })).status).toBe(401);
	});

	it('preserves a linked profile, onboards a second account, and guards persistent event threads', async () => {
		await env.USERS.put('original-user', JSON.stringify({
			id: 'original-user', username: 'campuser', email: 'existing@example.edu', role: 'organizer',
		}));
		await env.EMAILS.put('existing@example.edu', 'original-user');
		await env.SESSIONS.put('legacy', 'original-user');
		await env.SESSIONS.put('legacy-onboarding', JSON.stringify({ email: 'existing@example.edu', onboarding: true }));
		await env.EVENTS.put('first', JSON.stringify({ title: 'First event' }));
		await env.EVENTS.put('second', JSON.stringify({ title: 'Second event' }));

		const firstThread = 'discussion?id=first';
		const secondThread = 'discussion?id=second';
		const post = { text: 'Hi there' };
		for (const cookie of [undefined, 'sessionToken=legacy', 'sessionToken=legacy-onboarding']) {
			expect((await api(firstThread, { cookie })).status).toBe(401);
			expect((await api(firstThread, { cookie, body: post })).status).toBe(401);
		}
		const avatar = 'data:image/webp;base64,AA==';
		expect((await api('signup', {
			cookie: 'sessionToken=legacy-onboarding', body: { username: 'otheruser', avatar },
		})).status).toBe(401);

		const existingProof = { accessToken: await proof() };
		expect((await api('login', { body: existingProof })).status).toBe(409);
		await env.DISCUSSIONS.prepare('INSERT INTO legacy_microsoft_profiles VALUES (?, ?)')
			.bind(`${tenant}:${firstOid}`, 'original-user').run();
		const login = await api('login', { body: existingProof });
		expect(await login.json()).toEqual({ status: 'complete' });
		const firstCookie = cookieFrom(login);
		expect(await (await api('get-event?id=first', { cookie: firstCookie })).json())
			.toEqual({ id: 'first', title: 'First event' });
		expect((await (await api('user', { cookie: firstCookie })).json()).role).toBe('organizer');
		expect((await api('discussion?id=missing', { cookie: firstCookie })).status).toBe(404);
		expect((await api('discussion?id=missing', { cookie: firstCookie, body: post })).status).toBe(404);
		expect((await api(firstThread, { cookie: firstCookie, config: { ...bindings, DISCUSSIONS: undefined } })).status).toBe(503);

		const secondProof = { accessToken: await proof({ oid: secondOid, preferred_username: 'new@example.edu' }) };
		const onboarding = await api('login', { body: secondProof });
		expect(await onboarding.json()).toEqual({ status: 'needs_username' });
		const onboardingCookie = cookieFrom(onboarding);
		expect((await api(firstThread, { cookie: onboardingCookie })).status).toBe(401);
		expect((await api(firstThread, { cookie: onboardingCookie, body: post })).status).toBe(401);
		const signup = await api('signup', { cookie: onboardingCookie, body: { avatar, username: 'newuser' } });
		expect(signup.status).toBe(200);
		expect((await api('get-event?id=first', { cookie: cookieFrom(signup) })).status).toBe(200);
		const again = await api('login', { body: secondProof });
		expect(await again.json()).toEqual({ status: 'complete' });
		const secondCookie = cookieFrom(again);

		const read = async (thread, cookie) => (await (await api(thread, { cookie })).json()).messages;
		expect(await read(firstThread, secondCookie)).toEqual([]);
		for (const text of ['', '    ', 12, 'a'.repeat(501)]) {
			expect((await api(firstThread, { cookie: firstCookie, body: { text } })).status).toBe(400);
		}
		const text = '<b>Where do we meet?</b>';
		expect((await api(firstThread, {
			cookie: firstCookie, body: { text: `  ${text}  `, username: 'fake' },
		})).status).toBe(201);
		expect(await read(firstThread, secondCookie)).toEqual([
			{ id: expect.any(Number), username: 'campuser', createdAt: expect.any(Number), text },
		]);
		expect(await read(secondThread, secondCookie)).toEqual([]);

		const simultaneous = await Promise.all(Array.from({ length: 5 }, (_, index) =>
			api(index % 2 ? secondThread : firstThread, { cookie: firstCookie, body: { text: `Reply ${index}` } })
		));
		expect(simultaneous.map(response => response.status).sort()).toEqual([201, 201, 201, 201, 429]);
		const blocked = await api(secondThread, { cookie: firstCookie, body: post });
		expect(blocked.status).toBe(429);
		expect((await blocked.json()).error).toContain('5 messages per minute');
		expect((await api(secondThread, { cookie: secondCookie, body: post })).status).toBe(201);
		const allMessages = [...await read(firstThread, secondCookie), ...await read(secondThread, secondCookie)];
		expect(new Set(allMessages.map(message => message.text)).size).toBe(6);
	});
});
