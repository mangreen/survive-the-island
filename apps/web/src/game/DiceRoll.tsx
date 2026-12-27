/** 擲生物骰的過程：一顆紙骰子在棋盤上方翻滾，停下時正面就是結果。 */
import { useEffect, useState, type CSSProperties } from 'react';
import type { Creature } from '@sti/rules';
import { t } from '../i18n';
import { PALETTE } from '../paper/palette';
import { whaleFaceName, type SquidMode } from './describe';
import { TINTS } from './tint';

/** 烏賊面的底色：烏賊代表色 */
export const SQUID_FACE = TINTS.squid;

/** 六個面各在哪裡、各畫什麼：每種生物兩面，位置相對 */
const FACES: readonly { readonly place: string; readonly creature: Creature }[] = [
  { place: 'rotateY(0deg)', creature: 'shark' },
  { place: 'rotateY(180deg)', creature: 'shark' },
  { place: 'rotateY(90deg)', creature: 'whale' },
  { place: 'rotateY(-90deg)', creature: 'whale' },
  { place: 'rotateX(90deg)', creature: 'serpent' },
  { place: 'rotateX(-90deg)', creature: 'serpent' },
];

/** 停下時要轉到哪個角度，那一面才會朝前。寫法要和翻滾動畫的起點一致 */
export const FACE_FORWARD: Readonly<Record<Creature, string>> = {
  shark: 'rotateX(0deg) rotateY(0deg)',
  whale: 'rotateX(0deg) rotateY(-90deg)',
  serpent: 'rotateX(-90deg) rotateY(0deg)',
};

export function Silhouette({ creature }: { readonly creature: Creature | 'dolphin' | 'squid' }) {
  const paper = PALETTE.cream;
  return (
    <svg viewBox="0 0 64 40" aria-hidden="true" data-creature={creature}>
      {creature === 'serpent' && (
        <g fill="none" stroke={paper} strokeLinecap="round">
          <path d="M6 30 C14 8 22 8 28 24 S42 40 48 16" strokeWidth="7" />
          <path d="M48 16 q2 -8 9 -6" strokeWidth="9" />
          <path d="M58 10 l5 -2 M58 10 l5 3" strokeWidth="1.5" />
        </g>
      )}
      {creature === 'shark' && (
        <g>
          <path
            fill={PALETTE.ink}
            d="M10 31 C22 29 29 15 36 3 C37 13 42 25 56 31 C40 29 28 30 10 31 Z"
          />
          <g fill="none" stroke={paper} strokeWidth="2.4" strokeLinecap="round">
            <path d="M3 32 q7 -5 14 0 t14 0 t14 0 t18 0" />
            <path d="M8 38 q7 -5 14 0 t14 0 t14 0 t14 0" />
          </g>
        </g>
      )}
      {creature === 'whale' && (
        // 使用者自己畫的鯨魚（原始 1544×1019 座標，照原路徑縮放置中；挖空的部分透出骰面底色）
        <g transform="translate(4.8 2) scale(0.0353)">
          <path
            fill={paper}
            fillRule="evenodd"
            d="M 698,194 699,196 717,200 740,209 752,217 770,236 776,239 788,239 795,236 804,228 808,220 808,207 802,194 788,182 769,175 756,173 734,175 710,185 Z M 407,195 399,188 377,177 356,173 334,175 316,182 302,194 296,207 296,220 303,232 310,237 316,239 328,239 337,234 355,215 361,211 381,202 Z M 343,90 331,102 326,116 326,123 329,132 337,141 346,146 365,150 418,150 431,152 457,161 475,172 496,191 512,213 521,231 526,245 531,271 495,274 461,279 422,289 386,302 351,319 326,334 300,353 272,378 245,408 220,443 200,479 184,516 174,548 167,584 164,612 164,654 170,696 176,719 186,745 205,780 220,801 234,817 267,847 293,865 314,877 354,895 409,912 471,924 551,932 649,933 722,930 767,958 799,971 828,977 849,977 864,972 871,966 876,956 877,937 874,919 878,913 930,900 969,888 1009,872 1050,852 1078,836 1123,805 1147,785 1177,755 1201,726 1221,697 1232,679 1248,644 1264,588 1270,553 1273,521 1276,507 1280,497 1284,491 1300,477 1319,468 1352,457 1373,446 1394,431 1411,414 1426,392 1436,370 1441,352 1444,334 1443,301 1438,286 1431,281 1422,284 1401,300 1388,306 1372,309 1320,309 1304,312 1290,317 1271,328 1259,338 1247,351 1236,367 1221,348 1211,338 1196,327 1179,319 1153,313 1089,313 1070,306 1045,289 1036,290 1029,300 1027,309 1026,336 1028,352 1039,385 1054,410 1069,427 1094,447 1117,459 1163,476 1173,485 1174,488 1174,498 1172,505 1161,526 1150,541 1130,560 1109,573 1089,580 1080,582 1046,581 1027,575 1013,568 982,546 951,515 896,444 867,410 828,372 808,356 779,336 729,309 679,290 624,277 570,271 570,266 576,244 589,214 607,187 628,166 650,153 670,147 692,146 709,149 735,148 747,143 758,133 764,119 764,104 757,88 745,76 732,69 713,64 688,64 666,70 653,76 631,91 612,110 596,132 581,160 580,153 583,122 580,91 574,71 561,48 545,32 524,21 515,19 497,19 479,25 467,35 462,44 462,63 467,73 476,82 495,95 510,110 518,122 524,134 531,156 534,175 533,192 524,176 510,156 479,123 469,115 454,106 438,99 432,94 411,85 381,80 362,82 Z M 1083,769 1082,773 1063,789 1043,802 1013,817 945,845 897,859 866,865 860,863 851,852 840,823 840,815 844,811 898,807 959,799 1026,784 1079,767 Z M 258,760 260,757 266,756 337,774 438,791 507,799 591,805 619,809 625,812 635,823 670,877 665,882 653,883 586,883 541,881 469,873 416,862 380,851 357,842 321,823 291,801 271,781 260,766 Z"
          />
        </g>
      )}
      {creature === 'squid' && (
        // 使用者自己畫的烏賊（原始 512×512 座標，照原路徑縮放置中）；亮線用烏賊面的底色
        <g transform="translate(11.9 -1.2) scale(0.0785)">
          <path
            fill={paper}
            d="M256 28 C244 28 232 34 222 44 L114 140 C96 156 98 182 122 195 C132 200 140 202 148 202 C158 175 170 150 184 128 C160 175 142 238 134 300 C131 322 144 338 166 346 C196 356 226 361 256 361 C286 361 316 356 346 346 C368 338 381 322 378 300 C370 238 352 175 328 128 C342 150 354 175 364 202 C372 202 380 200 390 195 C414 182 416 156 398 140 L290 44 C280 34 268 28 256 28 Z"
          />
          <path
            fill={paper}
            d="M136 352 C136 352 120 378 94 378 C80 378 72 370 68 360 C63 350 48 354 48 368 C48 394 72 414 102 414 C128 414 148 402 160 388 C158 416 136 436 114 436 C100 436 94 446 96 456 C99 468 114 472 130 468 C166 460 198 432 210 398 C212 428 200 458 184 476 C176 485 178 498 190 502 C202 506 214 498 224 484 C240 462 250 430 256 398 C262 430 272 462 288 484 C298 498 310 506 322 502 C334 498 336 485 328 476 C312 458 300 428 302 398 C314 432 346 460 382 468 C398 472 413 468 416 456 C418 446 412 436 398 436 C376 436 354 416 352 388 C364 402 384 414 410 414 C440 414 464 394 464 368 C464 354 449 350 444 360 C440 370 432 378 418 378 C392 378 376 352 376 352 C338 369 298 378 256 378 C214 378 174 369 136 352 Z"
          />
          <path
            d="M222 152 C208 188 198 228 192 264"
            fill="none"
            stroke={SQUID_FACE}
            strokeWidth="18"
            strokeLinecap="round"
          />
        </g>
      )}
      {creature === 'dolphin' && (
        // 使用者自己畫的海豚（原始 1000×1000 座標，照原路徑縮放置中）
        <path
          fill={paper}
          transform="translate(-6.65 -17.94) scale(0.07616)"
          d="M 135 688 C 122 685, 126 670, 136 655 C 146 638, 144 610, 135 580 C 124 542, 126 495, 148 455 C 172 412, 222 392, 295 382 C 316 332, 362 308, 418 308 C 448 308, 474 313, 485 318 C 462 336, 430 352, 402 368 C 462 368, 522 380, 582 406 C 628 426, 668 446, 704 456 C 748 468, 795 456, 845 436 C 864 428, 876 420, 885 422 C 892 435, 888 465, 872 490 C 855 516, 825 530, 766 520 C 800 540, 826 568, 830 606 C 832 634, 824 662, 804 673 C 782 635, 745 585, 695 545 C 655 514, 620 505, 575 508 C 508 512, 438 534, 372 558 C 365 585, 372 612, 386 635 C 358 642, 326 630, 304 602 C 296 592, 292 585, 290 580 C 256 594, 224 614, 206 642 C 188 670, 160 692, 135 688 Z"
        />
      )}
    </svg>
  );
}

/**
 * 骰面上的圖案。鯨魚面依烏賊模式：取代時整面換成烏賊；
 * 加入時對角切成兩個三角形，左上鯨魚、右下烏賊。
 */
export function SplitArt() {
  return (
    <>
      <span className="half whale">
        <Silhouette creature="whale" />
      </span>
      <span className="half squid">
        <Silhouette creature="squid" />
      </span>
    </>
  );
}

export function FaceArt({
  creature,
  squid,
}: {
  readonly creature: Creature;
  readonly squid: SquidMode;
}) {
  if (creature === 'whale' && squid === 'add') return <SplitArt />;
  const shown = creature === 'whale' && squid === 'replace' ? 'squid' : creature;
  return (
    <>
      <Silhouette creature={shown} />
      <span>{shown === 'squid' ? t.game.whaleDie.squid : t.game.creatures[creature]}</span>
    </>
  );
}

/** 這一面的外觀（底色、淺底用深字、是否對切） */
export function faceLook(
  creature: Creature,
  squid: SquidMode,
): { readonly background: string; readonly className: string } {
  if (creature === 'whale' && squid === 'replace') {
    return { background: SQUID_FACE, className: 'light' };
  }
  if (creature === 'whale' && squid === 'add') {
    return {
      background: `linear-gradient(135deg, ${PALETTE.whale} 0 50%, ${SQUID_FACE} 50% 100%)`,
      className: 'split',
    };
  }
  return { background: PALETTE[creature], className: creature };
}

interface Props {
  readonly roller: string;
  readonly die: Creature;
  readonly squid: SquidMode;
  /** 場上沒有這種生物 */
  readonly wasted: boolean;
  /** 還在翻滾，不能先講結果 */
  readonly rolling: boolean;
  readonly rollMs: number;
  /** 停下後再停留多久才收起來 */
  readonly holdMs: number;
}

export function DiceRoll({ roller, die, squid, wasted, rolling, rollMs, holdMs }: Props) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (rolling) return;
    const timer = setTimeout(() => setGone(true), holdMs);
    return () => clearTimeout(timer);
  }, [rolling, holdMs]);
  if (gone) return null;
  const creature = die === 'whale' ? whaleFaceName(squid) : t.game.creatures[die];
  const style = { '--end': FACE_FORWARD[die], '--roll': `${rollMs}ms` } as CSSProperties;
  return (
    <div className="dice-show">
      <div className="die-view" aria-hidden="true">
        <div className="die" style={style}>
          {FACES.map((face) => {
            const look = faceLook(face.creature, squid);
            return (
              <div
                key={face.place}
                className={`die-face ${look.className}`}
                style={{
                  transform: `${face.place} translateZ(calc(var(--die) / 2))`,
                  background: look.background,
                }}
              >
                <FaceArt creature={face.creature} squid={squid} />
              </div>
            );
          })}
        </div>
      </div>
      <p className="dice-caption" role="status">
        {rolling ? t.game.show.rolling(roller) : t.game.show.rolled(roller, creature)}
        {!rolling && wasted && <small>{t.game.show.wasted(creature)}</small>}
      </p>
    </div>
  );
}
