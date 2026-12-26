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

export const unit1: Exercise[] = [
  {
    id: 'u1-steady-c',
    unit: 'Unit 1 · Pulse',
    title: 'Steady middle C',
    instructions:
      'Right-hand thumb on middle C (the C just left of the pair of black keys nearest the middle). Make every note the same length and the same loudness, like a clock ticking.',
    abc: header(66) + '!1!C C C C | C C C C | C2 C2 | C4 |]',
  },
  {
    id: 'u1-five-up',
    unit: 'Unit 1 · Pulse',
    title: 'Five fingers up',
    instructions: 'One finger per key, starting on middle C with your thumb. Aim for an even staircase of sound, with the last note ringing for four full beats.',
    abc: header(66) + '!1!C !2!D !3!E !4!F | !5!G4 |]',
  },
  {
    id: 'u1-up-and-back',
    unit: 'Unit 1 · Pulse',
    title: 'Up and back',
    instructions: 'Up the five notes and back down. Keep the beat steady at the turn, where it is tempting to rush.',
    abc: header(66) + '!1!C !2!D !3!E !4!F | !5!G !4!F !3!E !2!D | !1!C4 |]',
  },
  {
    id: 'u2-half-notes',
    unit: 'Unit 2 · Reading',
    title: 'Skips in half notes',
    instructions: 'Each half note lasts two beats: count "1-2" for every note. Most moves are skips, jumping over one white key; two are steps to the very next white key. The staff shows which: a skip goes line to line or space to space.',
    abc: header(72) + '!1!C2 !3!E2 | !5!G2 !3!E2 | !2!D2 !4!F2 | !3!E4 |]',
  },
  {
    id: 'u2-steps-skips',
    unit: 'Unit 2 · Reading',
    title: 'Steps and skips',
    instructions: 'Read by direction and distance: step (next key) or skip (jump one). Keep the beat even even when the pattern changes.',
    abc: header(66) + '!1!C !3!E !2!D !4!F | !3!E !5!G !4!F !2!D | !1!C4 |]',
  },
  {
    id: 'u2-three-four',
    unit: 'Unit 2 · Reading',
    title: 'Three beats in a bar',
    instructions: 'Count "1-2-3" in every bar and lean slightly into beat 1, like a waltz.',
    abc: header(80, '3/4') + '!1!C2 !3!E | !5!G3 | !4!F2 !2!D | !1!C3 |]',
  },
  {
    id: 'u2-left-hand',
    unit: 'Unit 2 · Reading',
    title: 'Left hand, five fingers',
    instructions: 'Left hand: little finger on the C one octave below middle C. The bass clef reads from the bottom up just like the treble. Make it as even as your right hand.',
    abc: header(60, '4/4', 'bass') + '!5!C, !4!D, !3!E, !2!F, | !1!G,4 |]',
  },
  {
    id: 'u2-ode-to-joy',
    unit: 'Unit 2 · Reading',
    title: 'Ode to Joy (first line)',
    instructions:
      'Beethoven’s melody, right hand, starting with finger 3 on E. The last bar has a dotted rhythm: hold the first E a little longer and make the D short, then hold the final D.',
    abc: header(80) + '!3!E E !4!F !5!G | G !4!F !3!E !2!D | !1!C C !2!D !3!E | E3/2 !2!D/2 D2 |]',
  },
];
