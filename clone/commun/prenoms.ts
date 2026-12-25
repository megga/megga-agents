// Les prénoms connus : ce qui dit sûrement qu'un nom est celui d'une personne (clone/src/titulaire/reparler.ts), sans accents et
// en minuscules, en français, en allemand, en italien, en espagnol, en portugais, en anglais et en Suisse. Un prénom absent
// d'ici est un doute. Celui qui est aussi un mot courant, un lieu ou un mois va dans PRENOMS_ET_MOTS.

const FRANCAIS = `
adele adeline adrien agathe agnes alain alban albert alex alexandra alexandre alexia alexis alice aline alison alix amandine amelie
anais andre andrea anne annick annie anouk antoine antoinette antonin ariane arlette arnaud arthur astrid audrey augustin aurelie
aurelien axel baptiste barbara bastien beatrice beatrix benedicte benjamin benoit berenice bernadette bernard bertrand brigitte
bruno camille carine carole catherine cecile cedric celine chantal charles chloe christelle christiane christine christophe claude
claudine clotilde colette corentin corinne cyril cyrille damien daniel daniele danielle david delphine denis denise didier dorothee
edith edmond edouard elisa elisabeth elise elodie eloise emilie emma emmanuel emmanuelle eric ernest estelle etienne eugenie eva
evelyne fabien fabienne fabrice fanny felicie felix fernand francine francis franck francois francoise frederic frederique gabriel
gabrielle gael gaelle gaetan gaspard gaston gauthier genevieve geoffrey georges gerald geraldine gerard ghislaine gilbert gilles
gisele gregoire gregory guillaume guillemette gustave gwenaelle gwendoline helene henri herve hubert hugo hugues ines irene isabelle
jacqueline jacques jeanne jeannine jeremie jeremy jerome joel joelle jonathan joseph josephine josette josiane jules julie julien
juliette justine karine kevin laetitia laura laure laurence laurent lea leo leonie leopold liliane lionel lisa loic louis louise luc
lucas lucie lucien lucienne ludivine ludovic lydie mael maelle maeva magali mamadou manon marc marcel marcelle margot marianne marie
marielle marion marlene martine mathias mathieu mathilde matthieu maurice maxence melanie melissa michel micheline mickael mireille
monique morgane muriel myriam nadege nadia nadine natacha natalie nathalie nathan nicolas nicole noemie oceane odette odile olivia
ophelie pascal pascale patrice patricia patrick paul paulette pauline perrine philippe quentin rachel raphael rayan raymond regine
regis remi remy renaud rene renee richard robert roger roland sabine sabrina salome samuel sandra sandrine sarah sebastien serge
severine simon simone solange solene sonia sophie stephane stephanie suzanne sylvain sylvaine sylvie tanguy theo theodore therese
thibaud thibault thibaut thierry thomas titouan tristan ugo ulysse valentin valerie vanessa veronique victor vincent viviane william
xavier yann yannick yvan yves yvette yvonne zoe`;

const ALLEMAND = `
achim adrian alexander alfred alina andreas angelika anita anja anna anneliese annemarie annette anton armin beate benedikt bernd
bernhard bettina birgit bjorn britta carl carsten christa christoph claudia cornelia dagmar daniela detlef diana dieter dirk dominik
doris eberhard elena elias elke elsbeth emil erich erika erwin esther eveline fabian florian franz franziska freddy fredi fredy
friedrich fritz gabriele georg gerd gerhard gertrud gisela gottfried gunter gunther hanna hannah hannes hans hansjorg hansjurg
hanspeter hansruedi hansueli harald hartmut hedwig heike heiko heinrich heinz helga helmut henning herbert hermann hildegard holger
ilse inge ingo ingrid irmgard ivo jakob jana jens joachim jochen johann johanna johannes jolanda jonas jorg josef julia jurg jurgen
karin karl karsten katharina kathi kathrin katja katrin kerstin klaus konrad kristina kurt lars lena levin lilian liselotte lothar
lotti ludwig lukas lutz manfred manuela markus marlies martina matthias michael michaela miriam monika moritz natascha nils nora
norbert olaf oliver oskar patrik petra philipp priska rahel rainer ralf rebekka reinhard renate rolf rosmarie rudolf ruth sascha
sebastian selina severin siegfried sigrid silke silvia sonja stefan stefanie steffen stephan susanne sven svenja tamara tanja theres
theresia thorsten tina tobias torsten trudi udo ulrich ulrike urs ursina ursula ute uwe verena walter werner werni wilhelm willi
willy winfried wolfgang`;

const ITALIEN = `
aldo alessandra alessandro alessia alessio angela antonella antonia antonio arianna camilla carla carlo carmela caterina cinzia
claudio cristina dario davide debora diego domenico donatella eleonora elia elisabetta emanuela emanuele enrico enzo ettore fabio
fabrizio fausto federica federico filippo fiorenza francesca francesco giacomo giancarlo gianluca gianni giorgia giorgio giovanna
giovanni giulia giulio giuseppe giuseppina graziella ilaria ivan leonardo loredana lorenzo luca lucia luciano luigi luisa marcello
marco maria mariangela mario marta matteo mattia maurizio mauro michela michele mirko monica nicola nicoletta ornella paola paolo
pasquale patrizia piero pietro prisca raffaele raffaella renato riccardo roberta roberto rocco rosanna rosaria salvatore sandro
sergio silvana silvio simona stefania stefano teresa tiziana tommaso umberto valentina valeria valerio vincenzo vittorio`;

const ESPAGNOL_PORTUGAIS = `
adriana afonso alberto alejandra alejandro alfonso alfredo alicia alvaro ana andres artur arturo augusto beatriz bernardo bruna
caetano carlos carmen carolina catalina catarina cecilia celia cristiano diogo duarte eduarda eduardo emilio enrique esteban felipe
fernanda fernando filipa filipe francisca francisco gabriela gerardo goncalo gonzalo guilherme guillermo gustavo hector helder
helena henrique ignacio isabel ismael jaime javier jimena joana joao joaquim joaquin jorge jose josefina juan juana lara leonor
leticia lidia lorena luis manuel marcos margarida mariana mateo mauricio miguel natalia noelia nuno nuria pablo paula paulo pedro
rafael ramon raquel raul renata ricardo rita rodrigo rogerio ruben rui susana tania telmo tiago tomas veronica vicente vitor yolanda`;

const ANGLAIS = `
aaron abigail adam alan allan amanda amelia amy andrew ann anthony ashley barry betty bob brandon brenda brian carolyn charlie
cheryl christina christopher connor craig cynthia deborah debra dennis diane donald dorothy douglas edward elizabeth emily ethan
evelyn gary george graham harry helen henry ian isabella jacob james jane janet janice jason jeffrey jennifer jerry jessica jim joan
joe john joyce judith judy justin karen kate katherine kathleen kathryn keith kelly kenneth kim kimberly kyle larry lauren lewis
liam logan lucy lynn margaret marilyn martha mary matthew megan michelle neil nicholas nigel noah pamela peter philip rebecca ronald
ryan samantha scott sharon shirley sophia stephen steven stuart susan terry timothy tracy trevor tyler wayne wendy zachary`;

const DE_SUISSE_ET_D_AILLEURS = `
abdoulaye agron ahmed aicha ali amina aminata amir anastasia andri anil arben ardit arjun ayse besnik bilal biljana blerim bojan
darko deepak dejan deniz dmitri dragan driton dusan elif elsa emre fabrina farid fatma fatmir fatou fatoumata flavio flurin gian
goran hakim hamza hassan heidi ibrahim ibrahima igor irina ismail ivana jasmine jelena jovana karim kemal khadija khalid kilian kobi
leila lina linh livia ljiljana lola loris ludmila luka malika margrit marko marlis mathis mehdi mehmet mia mike milena milos minh
mirjana mohamed mohammed moussa murat mustafa nabil nadja naima nenad nico nikola nina noemi nolan nour oksana oleg olga omar omer
ousmane priya rachid raj rajesh regula reto ruedi sacha salma samir samira sanjay seline seraina sergej shpresa silvan slobodan
snezana sofiane souad steve sunita swetlana tarek tatjana tim tom ueli valon vesna vjosa vladimir vreni walid yanis yasmina yasmine
youssef yulia yusuf zeynep zineb zoran`;

export const PRENOMS: ReadonlySet<string> = new Set([FRANCAIS, ALLEMAND, ITALIEN, ESPAGNOL_PORTUGAIS, ANGLAIS, DE_SUISSE_ET_D_AILLEURS].join(" ").split(/\s+/).filter(Boolean));

/** Aussi un mot, un lieu ou un mois (« une pierre », « à Florence ») : dans un texte, la majuscule d'un début de phrase ne suffit pas. */
export const PRENOMS_ET_MOTS: ReadonlySet<string> = new Set(
  `alba ambre angel armando aurore beat bianca bill blanche capucine caroline charlotte chiara christian claire clara clemence
    clement constance dean dominique ella emilia ernst eve flore florence franca franco frank grace grant guido guy heather holly
    iris jack jade jan jean juliet ladina leon marguerite marina marine mark martin massimo max maxime milan nino noel olivier
    orlando oscar otto pia pierre robin romain roman rosa rose said sam sara serena sofia solenne stella vera victoire victoria
    viola violette virginie will`.split(/\s+/),
);
