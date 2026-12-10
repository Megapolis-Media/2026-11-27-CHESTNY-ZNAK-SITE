import { execFileSync } from 'node:child_process';
import { access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const imported = process.argv[2];
if (!imported || process.argv.length !== 3) throw new Error('Usage: node scripts/build-soundtrack.mjs <Samples/Imported folder>');
const destination = fileURLToPath(new URL('../public/', import.meta.url));
const names = {
  ascending: 'ESM_Christmas_Glockenspiel_Bell_Ascending_2_Muted_Perc_Tonal.wav',
  twinkle: 'ESM_Christmas_Glockenspiel_Bell_Twinkle_4_Wet_Perc_Tonal.wav',
  bell: 'ESM_Christmas_Hand_Bell_Hit_Single_1_Perc_Dry.wav',
  dance: 'ESM_Christmas_Loop_Sleigh_Jingle_Bell_Steady_Slowed_1_Pitched_All_112.wav',
  whoosh: 'ESM_Christmas_Transition_Magic_Fire_Shimmer_Reveal_Deep_Bass_Whoosh_2.wav',
  chimes: 'ESM_Christmas_Wind_Chime_Fairy_Angel_Hits_Movement_2_Wet.wav',
  hat: 'ESM_Underground_Hat_One_Shot_Christmas_Type_Hi.wav',
};
for (const name of Object.values(names)) await access(join(resolve(imported), name));
const input = (name) => join(resolve(imported), names[name]);
const limit = 'alimiter=limit=0.891:level=false:latency=true';

function render(name, inputs, filters, complex = false) {
  const wav = name.endsWith('.wav');
  execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', ...inputs.flatMap((file) => ['-i', input(file)]),
    complex ? '-filter_complex' : '-af', filters, '-map', complex ? '[out]' : '0:a:0',
    '-vn', '-map_metadata', '-1', '-ar', '48000', '-ac', '2',
    '-c:a', wav ? 'pcm_s16le' : 'libvorbis', ...(wav ? [] : ['-q:a', '5']), join(destination, name),
  ], { stdio: 'inherit', windowsHide: true });
  console.log(name);
}

// Rebuild the two-part sweep, including the reversed +1 semitone tail from the Ableton arrangement.
render('sound-scan.ogg', ['whoosh', 'chimes'], [
  '[0:a]asplit[forward][reverse]',
  '[forward]atrim=duration=2.888341346,asetpts=PTS-STARTPTS[a]',
  '[reverse]areverse,atrim=start=2.228476763:end=5.090135417,asetpts=PTS-STARTPTS,asetrate=101708.457,aresample=48000,adelay=2888.341:all=1[b]',
  '[1:a]atrim=duration=5.625,asetpts=PTS-STARTPTS[c]',
  `[a][b][c]amix=inputs=3:normalize=0,atrim=duration=5.625,atempo=1.041666667,afade=t=in:d=0.025,afade=t=out:st=5.2:d=0.2,volume=0.794328,${limit}[out]`,
].join(';'), true);

render('sound-dance.ogg', ['dance'], `atrim=duration=5,asetpts=PTS-STARTPTS,afade=t=in:d=0.01,afade=t=out:st=4.75:d=0.25,volume=1.258925,${limit}`);
render('sound-roll-start.wav', ['ascending'], `atrim=duration=0.3125,asetpts=PTS-STARTPTS,afade=t=out:st=0.3095:d=0.003,volume=0.794328,${limit}`);
render('sound-roll-loop.wav', ['ascending'], `atrim=start=0.09375:end=0.3125,asetpts=PTS-STARTPTS,afade=t=in:d=0.003,afade=t=out:st=0.21575:d=0.003,volume=0.794328,${limit}`);
render('sound-roll-stop.ogg', ['ascending'], [
  '[0:a]asplit[brake][tail]',
  '[brake]atrim=start=0.09375:end=1.140625,asetpts=PTS-STARTPTS[a]',
  '[tail]atrim=start=1.203125:end=2.2556875,asetpts=PTS-STARTPTS[b]',
  `[a][b]concat=n=2:v=0:a=1,afade=t=out:st=2.0194:d=0.08,volume=0.794328,${limit}[out]`,
].join(';'), true);
render('sound-reveal.ogg', ['twinkle'], `afade=t=out:st=2.103:d=0.15,volume=0.794328,${limit}`);
render('sound-wish.ogg', ['bell'], `afade=t=out:st=4.106:d=0.25,volume=0.794328,${limit}`);
render('sound-return.wav', ['hat'], `afade=t=out:st=0.4:d=0.1,volume=0.794328,${limit}`);
