import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {getEscapeLevel} from '../src/lib/escape/generator.ts';
import {solveEscape} from '../src/lib/escape/solver.ts';
import {getNutsLevel} from '../src/lib/nuts/generator.ts';
import {getWordsLevel} from '../src/lib/words/generator.ts';
import {solveNutsGame} from '../src/lib/nuts/solver.ts';
const ranges={escape:[[2,6],[6,14],[12,22],[18,35]],nuts:[[7,14],[16,30],[36,50],[50,70]]};
// Word Wheel needs no solver: a board is only kept when every word on it was placed, and the fewest guesses
// possible is the number of words. Boards are sorted so the shortest ones come first.
for(const difficulty of ['easy','medium','hard','extra_hard']){
 const levels=[],seen=new Set();
 for(let seed=1;levels.length<100;seed++){
  if(seed>20000)throw Error('Word generation exhausted');
  const level=getWordsLevel(seed,difficulty);
  if(!level)continue;
  const key=level.slots.map(s=>s.word).sort().join(',');
  if(seen.has(key))continue;
  seen.add(key);levels.push({...level,minMoves:level.slots.length});
 }
 levels.sort((a,b)=>a.slots.length-b.slots.length||a.rows*a.cols-b.rows*b.cols);
 levels.forEach((l,i)=>{l.id=i+1;l.name=`Level ${i+1}`;});
 await mkdir('static/levels/words',{recursive:true});
 await writeFile(`static/levels/words/${difficulty}.json`,JSON.stringify(levels));
 console.log('Wrote words',difficulty,levels.length);
}

for(const game of ['escape','nuts']) for(const [di,difficulty] of ['easy','medium','hard','extra_hard'].entries()){
 if(process.argv.includes('--resume') && !(game==='nuts'&&process.argv.includes('--refresh-nuts'))){try{const saved=JSON.parse(await readFile(`static/levels/${game}/${difficulty}.json`,'utf8'));if(saved.length===100){console.log('Keep',game,difficulty);continue;}}catch{}}
 const levels=[],seen=new Set();const [min,max]=ranges[game][di];
 for(let seed=1;levels.length<100;seed++){
  const level=game==='escape'?getEscapeLevel(seed,difficulty):getNutsLevel(seed,difficulty,false);
  const key=game==='escape'?level.vehicles.map(v=>[v.isTarget?'target':'car',v.row,v.col,v.length,v.orientation].join(',')).sort().join('|'):level.bolts.map(b=>b.join(',')).sort().join('|');
  if(seen.has(key))continue;
  const solution=game==='escape'?solveEscape(level.vehicles):solveNutsGame(level.bolts,level.capacity??4,400000);
  if(!solution || solution.length<min || solution.length>max)continue;
  seen.add(key);levels.push({...level,capacity:game==='nuts'?level.capacity:undefined,minMoves:solution.length,solution});
  if(levels.length%20===0)console.log(game,difficulty,levels.length,'seed',seed);
  if(seed>100000)throw Error('Generation exhausted');
 }
 levels.sort((a,b)=>a.minMoves-b.minMoves);
 levels.forEach((l,i)=>{l.id=i+1;l.name=`Level ${i+1}`;});
 await mkdir(`static/levels/${game}`,{recursive:true});
 await writeFile(`static/levels/${game}/${difficulty}.json`,JSON.stringify(levels));
 console.log('Wrote',game,difficulty,levels[0].minMoves,levels.at(-1).minMoves);
}
