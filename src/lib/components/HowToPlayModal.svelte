<script lang="ts">
 import {modal} from './modal';
 import Icon from './Icon.svelte';
 import type {Game} from '#lib/level-library';
 let {gameType,onClose}:{gameType:Game;onClose:()=>void}=$props();
</script>
<div class="modal-overlay" role="presentation"><div use:modal={onClose} class="toy-card modal-card" role="dialog" aria-modal="true" aria-label="How to play" tabindex="-1">
 <div class="modal-heading"><h2>How to play</h2><button class="toy-button icon-button round" onclick={onClose} aria-label="Close help"><Icon name="x"/></button></div>
 <Icon name={gameType==='nuts'?'nut':gameType==='words'?'shuffle':'car'} size={48}/>
 {#if gameType==='words'}<p>Swipe across the letters to spell a word. Let go and it drops into the board.</p><p>Tapping letters one at a time works too — then tap the word to try it. Mix shuffles the wheel.</p><p>Find every word on the board to finish the level.</p><p>Tap a word you have found to see what it means.</p><p>Gold squares hold the tricky words. Find one and you win 3 stars.</p><p>A word that isn't on the board still earns a star.</p><p>A hint shows one letter. Three are free, then a hint costs 5 stars.</p>{:else if gameType==='nuts'}<p>Tap a bolt, then tap a matching colour or an empty bolt.</p><p>The matching group moves together. Fill each bolt with one colour.</p><p>+1 Bolt gives you one extra empty bolt for this level.</p>{:else}<p>Slide cars along their lanes. Clear a path for the red car to leave on the right.</p><p>With a keyboard, focus a car and use the arrow keys.</p>{/if}
 {#if gameType!=='words'}<p>Undo takes back one move. Your three hints are shared across this game.</p>{/if}
 <button class="toy-button coral" onclick={onClose}>Got it</button>
</div></div>
