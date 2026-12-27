export interface Exercise {
  id: string;
  unit: string;
  title: string;
  /** What to do, phrased around the sound rather than the body. */
  instructions: string;
  /** ABC notation. Numbers in !n! are finger numbers (1 = thumb). */
  abc: string;
}

const header = (bpm: number, meter = '4/4', clef = 'treble') => `X:1
M:${meter}
L:1/4
Q:1/4=${bpm}
K:C clef=${clef}
`;

/** Both hands on a grand staff: right hand on the treble staff, left hand on the bass. */
const grand = (bpm: number, rh: string, lh: string, meter = '4/4') => `X:1
M:${meter}
L:1/4
Q:1/4=${bpm}
%%score {RH LH}
K:C
V:RH clef=treble
${rh}
V:LH clef=bass
${lh}
`;

/** The target tempo written in an exercise. */
export function targetBpm(e: Exercise): number {
  return Number(/^Q:1\/4=(\d+)/m.exec(e.abc)?.[1] ?? 72);
}

/** The exercise's music at another tempo. */
export function atTempo(abc: string, bpm: number): string {
  return abc.replace(/^Q:.*$/m, `Q:1/4=${bpm}`);
}

const PULSE = 'Unit 1 · Pulse';
const READING = 'Unit 2 · Reading';

export const module1: Exercise[] = [
  {
    id: 'u1-steady-c',
    unit: PULSE,
    title: 'Steady middle C',
    instructions:
      'Right-hand thumb on middle C (the C just left of the pair of black keys nearest the middle). Make every note the same length and the same loudness, like a clock ticking.',
    abc: header(66) + '!1!C C C C | C C C C | C2 C2 | C4 |]',
  },
  {
    id: 'u1-long-short',
    unit: PULSE,
    title: 'Long and short',
    instructions:
      'Whole notes last four beats, half notes two, quarter notes one. Count "1-2-3-4" aloud in every bar and let each note ring for its whole count.',
    abc: header(66) + '!1!C4 | C2 C2 | C C C C | C2 C2 | C4 |]',
  },
  {
    id: 'u1-five-up',
    unit: PULSE,
    title: 'Five fingers up',
    instructions: 'One finger per key, starting on middle C with your thumb. Aim for an even staircase of sound, with the last note ringing for four full beats.',
    abc: header(66) + '!1!C !2!D !3!E !4!F | !5!G4 |]',
  },
  {
    id: 'u1-up-and-back',
    unit: PULSE,
    title: 'Up and back',
    instructions: 'Up the five notes and back down. Keep the beat steady at the turn, where it is tempting to rush.',
    abc: header(66) + '!1!C !2!D !3!E !4!F | !5!G !4!F !3!E !2!D | !1!C4 |]',
  },
  {
    id: 'u1-left-steady',
    unit: PULSE,
    title: 'Left hand, steady C',
    instructions:
      'Left-hand little finger on the C one octave below middle C (eight white keys down). The same even tick as with your right hand: every note equally long and equally loud.',
    abc: header(66, '4/4', 'bass') + '!5!C, C, C, C, | C,2 C,2 | C, C, C, C, | C,4 |]',
  },
  {
    id: 'u2-half-notes',
    unit: READING,
    title: 'Skips in half notes',
    instructions:
      'Each half note lasts two beats: count "1-2" for every note. Most moves are skips, jumping over one white key; two are steps to the very next white key. The staff shows which: a skip goes line to line or space to space.',
    abc: header(72) + '!1!C2 !3!E2 | !5!G2 !3!E2 | !2!D2 !4!F2 | !3!E4 |]',
  },
  {
    id: 'u2-steps-skips',
    unit: READING,
    title: 'Steps and skips',
    instructions:
      'Read by direction and distance: a step goes to the next white key, a skip jumps over one. Keep the beat even even when the pattern changes.',
    abc: header(66) + '!1!C !3!E !2!D !4!F | !3!E !5!G !4!F !2!D | !1!C4 |]',
  },
  {
    id: 'u2-treble-g',
    unit: READING,
    title: 'Landmark: treble G',
    instructions:
      'The treble clef curls around the second line from the bottom: that line is G, under your little finger. Find it first, then read the other notes as steps and skips from it.',
    abc: header(72) + '!5!G !4!F !3!E !4!F | !5!G !3!E !1!C2 | !5!G G !3!E E | !4!F !2!D !1!C2 |]',
  },
  {
    id: 'u2-three-four',
    unit: READING,
    title: 'Three beats in a bar',
    instructions: 'Count "1-2-3" in every bar and lean slightly into beat 1, like a waltz.',
    abc: header(80, '3/4') + '!1!C2 !3!E | !5!G3 | !4!F2 !2!D | !1!C3 |]',
  },
  {
    id: 'u2-dotted-half',
    unit: READING,
    title: 'Dotted half notes',
    instructions: 'A dot adds half again: a dotted half note lasts all three beats of the bar. Count "1-2-3" and hold it until the next bar begins.',
    abc: header(80, '3/4') + '!1!C !2!D !3!E | !4!F3 | !3!E !2!D !1!C | !2!D3 | !3!E !4!F !5!G | !3!E3 | !2!D E D | !1!C3 |]',
  },
  {
    id: 'u2-left-hand',
    unit: READING,
    title: 'Left hand, five fingers',
    instructions:
      'Left hand: little finger on the C one octave below middle C. The bass clef reads from the bottom up just like the treble. Make it as even as your right hand.',
    abc: header(60, '4/4', 'bass') + '!5!C, !4!D, !3!E, !2!F, | !1!G,4 |]',
  },
  {
    id: 'u2-bass-f',
    unit: READING,
    title: 'Landmark: bass F',
    instructions:
      'The two dots of the bass clef sit either side of the fourth line: that line is F, under your left index finger. Find it first, then read the rest as steps from it.',
    abc: header(66, '4/4', 'bass') + '!2!F, !1!G, !2!F, !3!E, | !4!D, !3!E, !2!F,2 | F, !3!E, !4!D, !5!C, | !4!D, !3!E, !5!C,2 |]',
  },
  {
    id: 'u2-au-clair',
    unit: READING,
    title: 'Au clair de la lune (left hand)',
    instructions: 'A French folk song, in the left hand. Little finger on C, an octave below middle C. Sing it in your head as you play: the tune should sound calm and even.',
    abc: header(72, '4/4', 'bass') + '!5!C, C, C, !4!D, | !3!E,2 !4!D,2 | !5!C, !3!E, !4!D, D, | !5!C,4 |]',
  },
  {
    id: 'u2-lightly-row',
    unit: READING,
    title: 'Lightly Row',
    instructions: 'A folk song, right hand, starting with your little finger on G. Make the half notes ring for their full two beats, then move on in time.',
    abc: header(80) + '!5!G !3!E E2 | !4!F !2!D D2 | !1!C !2!D !3!E !4!F | !5!G G G2 | G !3!E E2 | !4!F !2!D D2 | !1!C !3!E !5!G G | !1!C4 |]',
  },
  {
    id: 'u2-ode-to-joy',
    unit: READING,
    title: 'Ode to Joy (first line)',
    instructions:
      'Beethoven’s melody, right hand, starting with finger 3 on E. The last bar has a dotted rhythm: hold the first E a little longer and make the D short, then hold the final D.',
    abc: header(80) + '!3!E E !4!F !5!G | G !4!F !3!E !2!D | !1!C C !2!D !3!E | E3/2 !2!D/2 D2 |]',
  },
  {
    id: 'u2-ode-to-joy-2',
    unit: READING,
    title: 'Ode to Joy (both lines)',
    instructions:
      'The whole melody: the second line is the first with a new ending that comes home to C. Listen for the difference in the last bar.',
    abc:
      header(80) +
      '!3!E E !4!F !5!G | G !4!F !3!E !2!D | !1!C C !2!D !3!E | E3/2 !2!D/2 D2 |\n!3!E E !4!F !5!G | G !4!F !3!E !2!D | !1!C C !2!D !3!E | !2!D3/2 !1!C/2 C2 |]',
  },
  {
    id: 'u2-turns',
    unit: READING,
    title: 'Hands take turns',
    instructions:
      'Both hands in C position: right thumb on middle C, left little finger on the C below. The right hand climbs, then the left hand walks down from G. Keep the beat going across the handover.',
    abc: grand(72, '!1!C !2!D !3!E !4!F | !5!G4 | z4 | z4 |]', 'z4 | z4 | !1!G, !2!F, !3!E, !4!D, | !5!C,4 |]'),
  },
  {
    id: 'u2-merrily',
    unit: READING,
    title: 'Merrily We Roll Along (hands together)',
    instructions:
      'Right hand plays the tune; the left hand holds one long note per bar, C or G. Play them together on beat 1, and keep the left hand quiet so the tune sings over it.',
    abc: grand(
      72,
      '!3!E !2!D !1!C !2!D | !3!E E E2 | !2!D D D2 | !3!E !5!G G2 | !3!E !2!D !1!C !2!D | !3!E E E E | !2!D D !3!E !2!D | !1!C4 |]',
      '!5!C,4 | C,4 | !1!G,4 | !5!C,4 | C,4 | C,4 | !1!G,4 | !5!C,4 |]',
    ),
  },
];
