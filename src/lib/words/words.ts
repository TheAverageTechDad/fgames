// The word list behind Word Wheel. Hand-picked for young readers, then checked word by word against the system
// dictionary so nothing here is a typo (see words.test.ts), and filtered for anything unkind.

// Board words: every word a swipe can fill in. Three to five letters only, so what a child meets on the board stays
// short and readable; each puzzle adds its own longer key word on top.
const BOARD =
	'ace ant ape arm art ash ask ate axe bad bag ban bar bat bay bed bee beg bet bib bin bit bog box boy bud bug bun ' +
	'bus but buy bye cab cap car cat cod cog cot cow cry cub cup cut dad dam day den dew did dig dim dip dog dot dry ' +
	'due dug ear eat egg elf elk end eye fan far fat fed few fig fin fit fix fly fog for fox fry fun fur gap gas gem ' +
	'get gum had ham hat hay hen hid him hip his hit hog hop hot how hub hug hum hut ice icy ill ink inn jab jam jar ' +
	'jaw jet jig job jog joy jug key kid kit lab lad lap law lay leg let lid lie lip lit log lot low mad man map mat ' +
	'men met mix mob mop mud mug mum nap net new nib nod not now nut oak oar oat odd oil old one orb our out owl own ' +
	'pad pal pan paw pay pea peg pen pet pie pig pin pit pod pot pup put rag ram ran rap rat raw red rib rid rig rim ' +
	'rip rob rod rot row rub rug run sad sat saw say sea see set sew she shy sip sir sit six ski sky sly sob son sow ' +
	'spy sum sun tag tan tap tar tea ten tie tin tip toe ton too top tow toy try tub tug two urn use van vet vow wag ' +
	'war was wax way web wed wet who why wig win wok won yak yes yet zip zoo able acre aunt axle baby back bake ball ' +
	'band bang bank barn base bath beak bean bear beat beef been beep bell belt bend bent best bike bird bite blue ' +
	'boat body boil bold bone book boot born boss both bowl boys bump bunk buns burn bush busy cafe cage cake calf ' +
	'call calm came camp cane cape card care cart case cash cast cave cell chat chef chew chin chip chop city clam ' +
	'clap claw clay clip club clue coal coat code coin cold colt comb come cook cool copy cord cork corn cost cosy ' +
	'cows crab crew crib crop crow cube cubs cuff curl cute dark dart dash date dawn days dear deep deer desk dial ' +
	'dice dine dirt dish disk dive dock does dogs doll dome done door dots dove down drag draw drip drop drum duck ' +
	'dull dust each earn ears east easy eggs else even ever exit eyes face fact fade fall farm fast fawn feed feel ' +
	'feet fell felt fern figs file fill film find fine fire firm fish fist five flag flap flat flea fled flew flip ' +
	'flop flow foal foam foil fold folk food fool foot fork form four free frog from fuel full fuss gain game gate ' +
	'gave gear gift girl give glad glow glue goal goat gold golf gone good gown grab gram grew grid grin grip grow ' +
	'gulp gust hail hair half hall halt hand hang hard hare harm harp hats have hawk head heal heap hear heat heel ' +
	'held hens herd here hero hide high hike hill hint hive hold hole home hood hoof hook hoop hope horn hose host ' +
	'hour huge hump hunt hurt hush huts idea inch into iron jail jars jazz jeep jets jobs join joke jump junk just ' +
	'keep kept keys kick kids kind king kiss kite knee knit knot know lace lady laid lake lamb lamp land lane last ' +
	'late lawn lazy lead leaf leak lean leap left legs lend lens less lick life lift like lily limb lime limp line ' +
	'link lion lips list live load loaf loan lock logs lone long look loop lose loss lost loud love luck lump lung ' +
	'made mail main make male mall many maps mare mark mash mask mast mate math maze meal mean meat meet melt mend ' +
	'menu mess mice mild mile milk mill mind mine mint miss mist moan mole mood moon mops more moss most moth move ' +
	'much mugs mule must nail name near neat neck need nest nets news next nice nine nose note nuts oaks oats obey ' +
	'okay once only onto open oven over owls pack page paid pail pain pair pale palm pans park part pass past path ' +
	'pays peak pear peas peck peel pegs pens pest pets pick pier pigs pile pill pine pink pins pipe pits plan play ' +
	'plot plug plum plus pond pony pool poor pork port pose post pots pour pram pray prop puff pull pump pups pure ' +
	'push quit quiz race rack raft rage rags rail rain rake ramp rang rank rare rash rate rats rays read real rear ' +
	'reef rest rice rich ride ring rink ripe rise risk road roar robe rock rode role roll roof room root rope rose ' +
	'rosy rows rude rugs ruin rule rung runs rush rust sack safe said sail salt same sand sang sank save scan scar ' +
	'seal seat seed seek seem seen self sell send sent shed ship shoe shop shot show shut sick side sigh sign silk ' +
	'sing sink sips site size skin skip skis slam slap sled slid slim slip slot slow snap snow soak soap sock soft ' +
	'soil sold sole some song soon sore sort soup sour spin spot spun star stay stem step stew stir stop such suit ' +
	'sums sung sunk sure swam swan swap sway swim tail take tale talk tall tame tank tape taps task taxi team tear ' +
	'teas tell tent test text than that thaw them then they thin this thud tidy tied tile time tiny tips tire toad ' +
	'toes told tone tons took tool tops torn toss tour town toys trap tray tree trim trip trot true tube tuck tuna ' +
	'tune turf turn twig twin type ugly undo unit upon used vase vast vein verb very vest vine vote wait wake walk ' +
	'wall wand want warm warn wash wasp wave wavy ways weak wear weed week weep well went were west what when whip ' +
	'wide wife wild will wind wing wink wipe wire wise wish with wolf wood wool word wore work worm worn wrap yard ' +
	'yarn yawn year yell your zero zone zoom about above acorn actor adult again agree alarm album alert alien alike ' +
	'alive alone along aloud among angel anger angle ankle apart apple apron argue arise armed arrow aside atlas ' +
	'attic awake award aware bacon badge baker banjo barge basic basin baton beach beads beams bears beast began ' +
	'begin being bells belly below bench berry birds birth black blade blame blank blast blaze bleed blend bless ' +
	'blind blink block bloom blown blues board boast boats boots bored bossy bound bowls brain brake brand brass ' +
	'brave bread break breed brick bride brief bring brink brisk broad broke brook broom brown brush bunch bunny ' +
	'burnt burst cabin cable cadet camel candy canoe cards cargo carol carry carve catch cause caves chain chair ' +
	'chalk charm chart chase cheap cheat check cheek cheer chess chest chick chief child chill chimp china chips ' +
	'choir chose chunk cider claim clamp clash clasp class clean clear clerk click cliff climb cling cloak clock ' +
	'close cloth cloud clown clubs coach coast cocoa colon comet comic coral couch cough could count court cover ' +
	'crack craft crane crash crate crawl crazy cream creek creep crept crest crisp cross crowd crown crumb crush ' +
	'crust curly curve cycle daily dairy daisy dance dealt decay deeds delay dense depth desks diary diner dirty ' +
	'ditch diver dizzy dodge doing dolls donut doubt dough dozen draft drain drama drank drawn dream dress dried ' +
	'drift drill drink drive drops drove drown drums dryer ducks dusty dwarf eagle early earth easel eaten edges ' +
	'eight elbow elder elect empty enemy enjoy enter equal error essay event every exact exams exist extra fable ' +
	'faced facts fairy faith false fancy farms fault feast fence ferry fever fewer field fiery fifth fifty fight ' +
	'final finch finds fired first fists fixed flags flame flash fleet flesh flick fling float flock flood floor ' +
	'flour flown fluff fluid flute flyer focus foggy folks foods force forks forty found frame fresh fried fries ' +
	'frogs front frost frown fruit fully funny furry geese genie ghost giant girls given gives glass gleam globe ' +
	'glory glove going goods goose grace grade grain grand grant grape graph grass grate grave graze great green ' +
	'greet grief grill grind groan groom group grove growl grown guard guess guest guide guilt habit hairy hands ' +
	'handy happy harsh haste hatch haunt heads heard heart heavy hedge hello helps herbs hills hinge hobby holds ' +
	'holes holly honey hoped horns horse hotel hound hours house hover human humid hurry icing ideal igloo image ' +
	'index inner input irons issue ivory jeans jelly jewel joint joker jolly judge juice juicy jumbo jumps kayak ' +
	'kinds kings kitty knees knelt knife knock known koala label ladle lakes lamps lands large laser later laugh ' +
	'layer leads learn lease leash least leave ledge legal lemon level lever light liked lilac limbs limit lined ' +
	'liner lions lists lived liver llama loads local locks lodge logic loose lorry loses lotus loyal lucky lunar ' +
	'lunch lungs lying magic maize major maker males mango maple march marsh match maths maybe mayor meals means ' +
	'meant medal media melon mercy merry messy metal meter might mimic mince minds miner minor minus mixed model ' +
	'moist money month moral motor mound mount mouse mouth moved movie mower muddy munch music naked named names ' +
	'nanny nasty needs nerve never newly night ninth noble noise noisy north noses notes novel nurse nutty oasis ' +
	'ocean offer often olive onion opens opera orbit order organ other otter ought ounce outer owner paced packs ' +
	'pages pails paint pairs panda panel pants paper parks party pasta paste patch paths patio pause peace peach ' +
	'pearl pedal peels penny perch petal phone photo piano picks piece piggy piles pilot pinch pines pipes pitch ' +
	'pixel pizza place plain plane plank plant plate plays plaza plump plums point polar ponds poppy porch ports ' +
	'posts pouch pound power prank prawn press price pride prime print prize probe proof proud prove prune pulse ' +
	'punch pupil puppy purse queen quest queue quick quiet quilt quite quote radar radio rails rainy raise rally ' +
	'ranch range rapid ratio reach react ready realm rebel refer relax reply reset resin retry rhyme rider ridge ' +
	'rifle right rigid rinse risky rival river roads roast robin robot rocks rocky rodeo roles rolls roofs rooms ' +
	'roots ropes rough round route royal rugby ruler rural rusty sadly safer saint salad sales salty sandy satin ' +
	'sauce saved scale scalp scare scarf scene scent scoop scope score scout scrap scrub seals seats seeds seize ' +
	'sense serve seven shade shaft shake shall shame shape share shark sharp shave sheep sheer sheet shelf shell ' +
	'shift shine shiny ships shirt shock shoes shoot shops shore short shout shown shrub siege sight silky silly ' +
	'since siren sixth sixty sized skate skill skirt skull slate sleek sleep sleet slept slice slide slime slope ' +
	'slots small smart smash smell smile smoke snack snail snake sneak sniff snore snowy soapy socks solar solid ' +
	'solve sorry sound soups south space spade spare spark speak spear speed spell spend spent spice spicy spike ' +
	'spill spine spite spoke spoon sport spots spout spray spree squad squat stack staff stage stain stair stake ' +
	'stale stalk stall stamp stand stare start state stays steak steal steam steel steep steer stems stick stiff ' +
	'still sting stink stock stole stone stood stool stoop store storm story stout stove strap straw strip study ' +
	'stuff stump sugar suite sunny super swamp swans swear sweat sweep sweet swell swept swift swing swirl sword ' +
	'syrup table tacks tails taken tales talks tamer tanks tapes tasks taste teach teams tears teeth tempo tends ' +
	'tenth tents thank theft their theme there these thick thief thigh thing think third thorn those three threw ' +
	'throb throw thumb tidal tiger tight tiles timer times tired title toads toast today token tones tools tooth ' +
	'topic torch total touch tough towel tower towns trace track trade trail train tramp trash tread treat trees ' +
	'trend trial tribe trick tried tries trips troop trout truck truly trunk trust truth tubes tulip tummy tunes ' +
	'turns tutor twice twigs twins twist typed tyres uncle under union unite unity until upper upset urban usage ' +
	'usual vague valid value valve vault venue verbs verse video views villa vines vinyl viola viper virus visit ' +
	'vital vivid vocal voice vowel wafer wages wagon waist waits wakes walks walls waltz wands wants warms warns ' +
	'waste watch water waved waves weary weave wedge weeds weeks weigh weird whale wheat wheel where which while ' +
	'whine whirl whisk white whole whose widen wider width windy wings wiped wired wires wiser witch woman women ' +
	'woods words works world worry worse worst worth would wound woven wrist write wrong wrote yacht yards yeast ' +
	'yield young yours youth zebra zones';

// Key words. The letters of one of these make the wheel, and the word itself is the longest word on the board: four
// letters on easy, five on medium, then these six- and seven-letter ones on hard and extra hard.
const KEY6 =
	'anchor animal artist autumn bakery banana basket beetle bottle branch bridge bucket butter button camera candle ' +
	'carrot castle cattle cheese cherry circle circus clover coffee corner cotton cousin crayon desert dinner doctor ' +
	'donkey dragon engine family farmer father finger flower forest friend garage garden guitar hammer handle helmet ' +
	'horses island jacket jungle kettle kitten ladder letter lizard magnet magpie market meadow minute mirror monkey ' +
	'mother muffin museum napkin needle nephew number orange orchid oyster packet paddle palace parcel parent parrot ' +
	'pencil people pepper picnic pigeon pillow pirate planet pocket pollen poster potato puddle puffin puppet purple ' +
	'puzzle rabbit racket ribbon rocket runner saddle safari sailor salmon sandal saucer school screen season second ' +
	'shadow shovel shower silver singer sister skater sledge soccer spider spring squash statue summer sunset supper ' +
	'sweets tablet tailor teapot temper tennis ticket timber tomato tongue toucan travel trophy tunnel turkey turnip ' +
	'turtle violin wallet walnut walrus window winter wizard wonder yellow zigzag zipper';
const KEY7 =
	'acrobat airport animals balloon bandage banquet bathtub battery bedroom beehive bicycle biscuit blanket blossom ' +
	'bouquet bracket brother buffalo builder bulldog cabbage cabinet caravan carrots cartoon ceiling chamber chicken ' +
	'chimney cottage counter cowboys crayons crumble cupcake curtain cushion cyclist dentist diamond dolphin doorway ' +
	'drummer eyebrow factory feather fifteen fishing flannel flowers freezer gallery garland giraffe glacier glasses ' +
	'gorilla gymnast habitat haircut hallway hamster handbag harvest holiday hornets iceberg jackets janitor journey ' +
	'jukebox kitchen kittens lantern leopard lettuce library machine mailbox mansion marbles mermaid monster morning ' +
	'mustard napkins octopus orchard ostrich outdoor package pancake panther parsley peacock pelican penguin picture ' +
	'pigment pillows popcorn postbox pottery present pudding pumpkin pyramid raccoon railway rainbow recipes rooster ' +
	'sandals sandbox sardine sausage scooter seaside seaweed shampoo sheriff shuttle snorkel soldier speaker spinach ' +
	'stadium station stomach sunrise teacher thunder tonight toolbox tractor trailer trumpet tugboat turtles unicorn ' +
	'uniform village volcano waffles walnuts weather wedding weekend whisker windows yoghurt';

// Words that never appear on a board but are real all the same, so spelling one earns its star instead of a telling
// off. Picked by hand from the system dictionary (which is a 1913 Webster's, full of words no child should be told
// are words) and kept to the common, kind ones. Checked word by word in words.test.ts.
const EXTRA =
	'act add ado age ago aha aid ail aim air all amp and any apt arc are ark asp awe aye baa bid big boa bob boo ' +
	'bop bow can cob coo cop coy cud cue dab die din dub duo dye eel ego eke elm emu eon era err ewe fad fee fir ' +
	'foe gal gel gnu got gut hem her hew hoe hue imp ion ire irk its jot keg kin lag lax led lob may mew mid mow ' +
	'nab nag nay nip nor nub nun oaf ode oft ohm opt orc ore owe par pat pep pip pro pry pug pun ray ref rev roe rue ' +
	'rut rye sag sap sin soy spa sty sub sue sup tab tad tee the tic tot ugh vat vie wad wee wit woo wow wry yam ' +
	'yap yen yep yip ache aged aide airy akin alas aloe alms also amen amid ante anti arch area arid arms army atom ' +
	'atop auto awry bail bait bald bale balm barb bare bark bask bond boom bout brag bran bray bred brig brow ' +
	'cent cite clan clod clot cone cope core coop crag cram cure cyan dale damp dare deal deny dose doze drew ' +
	'dual ease eats edge epic etch fair fame fare fate fear feat fend fore fort fowl glee glen gnat heir helm ' +
	'herb hers hire icon idle idly idol inks isle itch item lain lair lame lisp lobe lord lure maid mane mesh ' +
	'mime mire mite moat mode mute newt node nosy noun numb oath oboe odor ogre pace pane pant peek peer ping plea ' +
	'plod plow poet poke pole pore pout prey prod puck raid reap redo reed rein rely rite sage sale skid slab slop ' +
	'snip soar soda soot sown span spur stub tack tarp tart teal tint tote trek trio trod tuba typo unto urge user ' +
	'veal wade ward wart wary whir whoa wisp wren yoke';

const board = BOARD.split(' ');
/** Every word the board may hold, for a quick "is that a word?" check. */
export const WORDS = new Set(board);
/** Key words by letter count: the wheel for one puzzle is an anagram of one of these. */
export const KEYS: Record<number, string[]> = { 4: board.filter(w => w.length === 4), 5: board.filter(w => w.length === 5), 6: KEY6.split(' '), 7: KEY7.split(' ') };

/** The letters of `word` as counts, for asking whether one word fits inside another's letters. */
export const tally = (word: string) => { const t: Record<string, number> = {}; for (const c of word) t[c] = (t[c] ?? 0) + 1; return t; };

/** Every word Word Wheel accepts: the board words plus the extras. */
const ALL = new Set([...board, ...EXTRA.split(' ')]);
export const isWord = (word: string) => ALL.has(word);

/** Board words that can be spelled from `letters`, each letter used at most as often as it appears. */
export function subWords(letters: string) {
	const have = tally(letters);
	return board.filter(w => { const need = tally(w); return Object.keys(need).every(c => need[c] <= (have[c] ?? 0)); });
}
