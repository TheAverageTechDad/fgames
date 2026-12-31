<script lang="ts">
	import './layout.css';
	import type { LayoutProps } from './$types';
	import { onMount } from 'svelte';
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import { updated } from '$app/state';

	let { children }: LayoutProps = $props();

	// A home-screen app can stay open for days on old code. It looks for a new version on every page change and on every
	// return, and picks it up with a full load: on the home screen at once, otherwise at the next page change, never mid-game.
	afterNavigate(() => void updated.check());
	beforeNavigate(({ willUnload, to }) => { if (updated.current && !willUnload && to?.url) location.href = to.url.href; });
	const back = async () => { if (!document.hidden && (await updated.check()) && location.pathname === '/') location.reload(); };


    onMount(() => {
        // A long press on a phone selects text or opens a menu on top of the game's own hold; no page here has text to select.
        const block = (event: Event) => event.preventDefault();
        for (const type of ['contextmenu', 'selectstart', 'dragstart']) document.addEventListener(type, block);
        document.addEventListener('visibilitychange', back);
        if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
        const register = () => {
            if (!navigator.onLine) return;
            // A failed update must not break a previously installed offline app.
            void navigator.serviceWorker.register('/service-worker.js').catch(() => {});
        };
        register();
        window.addEventListener('online', register);
        return () => window.removeEventListener('online', register);
    });

</script>

{@render children()}
