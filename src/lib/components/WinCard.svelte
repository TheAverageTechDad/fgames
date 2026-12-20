<script lang="ts">
 import {modal} from './modal';
 import Icon from './Icon.svelte';
 let {moves,best,onNext,onReplay,last=false,assisted=false,noun='moves',extra=''}:{moves:number;best:number;onNext:()=>void;onReplay:()=>void;last?:boolean;assisted?:boolean;noun?:string;extra?:string}=$props();
</script>
<div class="modal-overlay" role="presentation">
 <div use:modal={onReplay} class="toy-card win-card" role="dialog" aria-modal="true" aria-label="Level complete" tabindex="-1">
 <Icon name="trophy" size={56}/>
 <h2>{moves===best&&!assisted?'Perfect solve!':'Nicely solved!'}</h2>
 <p>Solved in {moves} {noun}</p><p class="muted">{assisted?'Extra bolt used':`Best possible: ${best}`}</p>{#if extra}<p class="earned-line">{extra}</p>{/if}
 <button class="toy-button coral" onclick={onNext}>{last?'Back to levels':'Next'}</button>
 <button class="toy-button" onclick={onReplay}>Replay</button>
 </div>
</div>
<style>.earned-line{display:flex;align-items:center;gap:7px;margin-top:-10px;padding:6px 14px;border:2px solid var(--ink);border-radius:99px;background:linear-gradient(#ffd56b,#f5a623);font-size:17px}</style>
