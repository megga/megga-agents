// Les prénoms connus : ce qui dit sûrement qu'un nom est celui d'une personne (clone/src/titulaire/reparler.ts), sans accents et
// en minuscules, en français, en allemand, en italien, en espagnol, en portugais, en anglais et en Suisse. Un prénom absent
// d'ici est un doute. Celui qui est aussi un mot courant, un lieu ou un mois va dans PRENOMS_ET_MOTS.

const FRANCAIS = `
adele adeline adrien agathe agnes alain alban albert alex alexandra alexandre alexia alexis alice aline alison alix amandine amelie
anais andre andrea anne annick annie antoine antoinette antonin ariane arnaud arthur astrid audrey augustin aurelie aurelien
axel baptiste barbara bastien beatrice benedicte benjamin benoit bernadette bernard bertrand brigitte bruno camille carine carole
catherine cecile cedric celine chantal charles chloe christelle christiane christine christophe claude claudine corentin corinne cyril
cyrille damien daniel daniele danielle david delphine denis denise didier dorothee edith edouard elisa elisabeth elise
elodie eloise emilie emma emmanuel emmanuelle eric estelle etienne eugenie eva fabien fabienne fabrice fanny felicie felix fernand
francine francis franck francois francoise frederic frederique gabriel gabrielle gael gaelle gaetan gaspard gauthier genevieve
geoffrey georges geraldine gerard ghislaine gilbert gilles gisele gregoire gregory guillaume guillemette gustave gwenaelle helene
henri herve hubert hugo hugues ines irene isabelle jacqueline jacques jeanne jeannine jeremie jeremy jerome joel joelle
jonathan joseph josephine josette josiane jules julie julien juliette justine karine kevin laetitia laura laure laurence laurent
lea leo leonie leopold lionel lisa loic louis louise luc lucas lucie lucien lucienne ludivine ludovic lydie mael maelle magali manon
marc marcel marcelle margot marianne marie marielle marion marlene martine mathias mathieu mathilde matthieu maurice maxence
melanie melissa michel micheline mickael mireille monique morgane muriel myriam nadege nadia nadine natacha nathalie nathan nicolas nicole
noemie odile olivia pascal pascale patrice patricia patrick paul paulette pauline perrine philippe quentin rachel raphael
raymond regine regis remi remy renaud rene renee richard robert roger roland sabine sabrina salome samuel sandra
sandrine sarah sebastien serge severine simon simone solange solene sonia sophie stephane stephanie suzanne sylvain sylvaine sylvie
tanguy theo theodore therese thibault thibaut thierry thomas tristan ugo ulysse valentin valerie vanessa veronique victor vincent
viviane william xavier yann yannick yvan yves yvette yvonne zoe`;

const ALLEMAND = `
achim adrian alexander alfred andreas angelika anita anja anna anneliese annette anton armin beate benedikt bernd bernhard bettina
birgit bjorn britta carsten christa christoph claudia cornelia dagmar daniela detlef dieter dirk doris eberhard elena elias elke emil
erich erika erwin esther fabian florian franziska friedrich fritz gabriele georg gerd gerhard gertrud gisela gottfried gunter gunther
hanna hannah hannes hans harald hartmut heike heiko heinrich helga helmut henning herbert hermann hildegard holger ilse inge ingo
ingrid irmgard jakob jana jens joachim jochen johann johanna johannes jonas jorg josef julia jurg jurgen karin karl karsten katharina
kathrin katja katrin kerstin klaus konrad kristina kurt lars lena lothar ludwig lukas lutz manfred manuela markus marlies martina
matthias michael michaela monika moritz nils norbert olaf oliver oskar petra philipp rainer ralf reinhard renate rolf rudolf
ruth sascha sebastian siegfried sigrid silke silvia sonja stefan stefanie steffen susanne sven svenja tanja thorsten tobias torsten udo
ulrich ulrike urs ursula ute uwe verena walter werner wilhelm winfried wolfgang`;

const ITALIEN = `
alessandra alessandro alessia alessio angela antonella antonia antonio arianna camilla carla carlo carmela caterina cinzia claudio
cristina dario davide debora diego domenico eleonora elisabetta emanuela emanuele enrico enzo ettore fabio fabrizio federica federico
filippo francesca francesco giacomo giancarlo gianluca gianni giorgia giorgio giovanna giovanni giulia giulio giuseppe giuseppina graziella
ilaria ivan leonardo lorenzo luca lucia luciano luigi luisa marcello marco maria mariangela mario marta matteo mattia maurizio mauro
michela michele mirko monica nicola nicoletta ornella paola paolo pasquale patrizia piero pietro raffaele raffaella renato riccardo
roberta roberto rocco rosanna salvatore sandro sergio silvio simona stefania stefano teresa tiziana tommaso umberto valentina valeria
valerio vincenzo vittorio`;

const ESPAGNOL_PORTUGAIS = `
adriana afonso alberto alejandra alejandro alfonso alfredo alicia alvaro ana andres artur arturo augusto beatriz bernardo bruna
caetano carlos carmen carolina catalina catarina cecilia celia cristiano diogo duarte eduarda eduardo emilio enrique esteban felipe
fernanda fernando filipa filipe francisca francisco gabriela gerardo goncalo gonzalo guilherme guillermo gustavo hector helena
henrique ignacio isabel ismael jaime javier jimena joana joao joaquim joaquin jorge jose josefina juan juana leonor leticia
lidia lorena luis manuel marcos margarida mariana mateo mauricio miguel natalia noelia nuno nuria pablo paula paulo pedro rafael ramon
raquel raul renata ricardo rita rodrigo rogerio ruben rui susana tania telmo tiago tomas veronica vicente vitor yolanda`;

const ANGLAIS = `
aaron abigail adam amanda amy andrew ann anthony ashley betty brandon brenda brian carolyn cheryl christina
christopher connor cynthia deborah debra dennis diane donald dorothy douglas edward elizabeth emily ethan evelyn george graham helen
henry ian isabella jacob james jane janet janice jason jeffrey jennifer jerry jessica joan john joyce judith judy justin karen kate katherine
kathleen kathryn keith kelly kenneth kimberly kyle larry lauren liam lucy margaret marilyn martha mary matthew megan michelle neil nicholas
noah pamela peter philip rebecca ronald ryan samantha sharon shirley sophia stephen steven susan terry timothy tyler
zachary`;

const DE_SUISSE_ET_D_AILLEURS = `
andri elsa fabrina flavio flurin gian heidi jasmine kilian lina livia lola loris marlis margrit mathis mehmet mia mike milos murat mustafa
nico nikola nina noemi nolan regula reto ruedi sacha seraina silvan steve tim tom ueli vreni yanis yasmine
ahmed aicha amina arben besnik dragan fatma goran hassan ibrahim jelena karim khadija khalid leila malika mehdi milena mohamed
mohammed naima omar rachid samir samira souad youssef zoran`;

export const PRENOMS: ReadonlySet<string> = new Set([FRANCAIS, ALLEMAND, ITALIEN, ESPAGNOL_PORTUGAIS, ANGLAIS, DE_SUISSE_ET_D_AILLEURS].join(" ").split(/\s+/).filter(Boolean));

/** Aussi un mot, un lieu ou un mois (« une pierre », « à Florence ») : dans un texte, la majuscule d'un début de phrase ne suffit pas. */
export const PRENOMS_ET_MOTS: ReadonlySet<string> = new Set(
  `alba ambre angel aurore beat bianca bill blanche capucine caroline charlotte chiara christian clara claire clemence clement constance
dominique ernst eve flore florence franco grace guido guy iris jade jan jean juliet marguerite marina marine mark martin massimo max maxime
noel olivier pierre robin romain roman rosa rose sam sara serena sofia stella vera victoire victoria viola violette virginie will`.split(/\s+/),
);
