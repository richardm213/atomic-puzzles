import "./HowCoinsWork.css";

import {
  faArrowRight,
  faCheck,
  faClockRotateLeft,
  faTriangleExclamation,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { Link } from "@tanstack/react-router";

import { PUZZLE_CREATION_REWARDS } from "../../../shared/domain/puzzles/puzzleCreationRewards";
import type { PuzzleAttemptColor } from "../../../shared/domain/puzzles/puzzleGrading";
import { PuzzleAttemptResult } from "../../components/PuzzleAttemptResult/PuzzleAttemptResult";
import { Seo } from "../../components/Seo/Seo";
import { formatCoinAmount } from "../../lib/coins/coinDisplay";
import { DAILY_COIN_BONUS } from "../../lib/coins/coins";
import { appAssetPath } from "../../utils/appAssetPath";

const solvingRewards = [
  ["V1", 1, -5],
  ["V2", 2, -3],
  ["V3", 3, -1.5],
  ["V4", 5, -0.5],
  ["V5–V6", 10, 0],
] as const;

const attemptExamples: {
  color: PuzzleAttemptColor;
  result: string;
  correct: boolean;
  solved?: boolean;
}[] = [
  { color: "green", result: "Solved on try 1", correct: true },
  { color: "yellow", result: "Solved on try 2", correct: false },
  { color: "orange", result: "Solved on try 3", correct: false },
  { color: "red", result: "Solved after 3+ incorrect moves", correct: false, solved: true },
  { color: "red", result: "Not solved · 1–2 misses", correct: false },
  { color: "purple", result: "Not solved 3+ misses", correct: false },
  { color: "blue", result: "Both graded solves without a mistake", correct: true },
];

const CoinAmount = ({ amount }: { amount: number }) => (
  <span className={amount < 0 ? "coinGuideAmount coinGuideAmountPenalty" : "coinGuideAmount"}>
    <img src={appAssetPath("/images/coins/gold-coin-stack-v2.png")} alt="" />
    {formatCoinAmount(amount)}
  </span>
);

export const HowCoinsWorkPage = () => (
  <div className="page coinGuidePage">
    <Seo
      title="How to Earn Coins"
      description="Learn how to earn Atomic Coins from puzzles, daily bonuses, and betting."
      path="/shop/how-coins-work"
    />
    <div className="panel coinGuidePanel">
      <header className="coinGuideHeader">
        <Link className="coinGuideBackLink" to="/shop">
          Back to shop
        </Link>
        <h1>How to earn coins</h1>
      </header>

      <section className="coinGuideSection" aria-labelledby="solve-puzzle-rewards">
        <h2 id="solve-puzzle-rewards">Solve puzzles</h2>
        <div className="coinOutcomeTableWrap">
          <table className="coinOutcomeTable">
            <thead>
              <tr>
                <th scope="col">Level</th>
                <th scope="col">Solve</th>
                <th scope="col">First miss</th>
              </tr>
            </thead>
            <tbody>
              {solvingRewards.map(([level, reward, penalty]) => (
                <tr key={level}>
                  <th scope="row">{level}</th>
                  <td>
                    <CoinAmount amount={reward} />
                  </td>
                  <td>{penalty === 0 ? "0" : <CoinAmount amount={penalty} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="coinGradingKey">
          <div>
            <dt>Rated</dt>
            <dd>Affects your puzzle rating.</dd>
          </div>
          <div>
            <dt>Graded</dt>
            <dd>Affects your coins and Other Attempts color.</dd>
          </div>
        </dl>
      </section>

      <section className="coinGuideSection" aria-labelledby="retry-rewards-heading">
        <h2 id="retry-rewards-heading">Wrong? You can still earn coins.</h2>
        <p>
          Keep trying without revealing the solution. The first three misses each halve the reward.
        </p>
        <figure className="coinRetryChart">
          <figcaption>Misses before solving → reward</figcaption>
          <ol>
            {[100, 50, 25, 12.5, 0].map((share, misses) => (
              <li key={misses}>
                <strong>{share}%</strong>
                <div className="coinRetryTrack" aria-hidden="true">
                  <span style={{ height: `${share}%` }} />
                </div>
                <span>
                  {misses === 4 ? "4+" : misses} {misses === 1 ? "miss" : "misses"}
                </span>
              </li>
            ))}
          </ol>
        </figure>
        <p>
          Miss costs: <strong>full → ½ → ¼ → ⅛</strong>. After 4 misses, you can keep trying for
          free and solving earns 0 coins.
        </p>
        <figure className="coinRetryExample">
          <figcaption>V3 example: wrong once, then solve</figcaption>
          <div>
            <span>
              <FontAwesomeIcon icon={faXmark} aria-hidden="true" />
              <CoinAmount amount={-1.5} />
            </span>
            <FontAwesomeIcon icon={faArrowRight} aria-label="then" />
            <span>
              <FontAwesomeIcon icon={faCheck} aria-hidden="true" />
              <CoinAmount amount={1.5} />
            </span>
            <strong>= 0 net</strong>
          </div>
        </figure>
      </section>

      <section className="coinGuideSection" aria-labelledby="grading-cooldown-heading">
        <h2 id="grading-cooldown-heading">When does grading return?</h2>
        <figure
          className="coinGradingCycle"
          aria-label="Grading: first solve, 2-month waiting period, second graded solve, permanently ungraded"
        >
          <svg
            className="coinGradingCycleArrows"
            viewBox="0 0 100 100"
            fill="none"
            aria-hidden="true"
          >
            <defs>
              <marker
                id="coin-cycle-arrow"
                viewBox="0 0 5 5"
                refX="4"
                refY="2.5"
                markerWidth="5"
                markerHeight="5"
                markerUnits="userSpaceOnUse"
                orient="auto"
              >
                <path d="M0 0 5 2.5 0 5Z" fill="currentColor" />
              </marker>
            </defs>
            {[0, 90, 180].map((rotation) => (
              <path
                key={rotation}
                d="M75 6.7 A50 50 0 0 1 93.3 25"
                transform={`rotate(${rotation} 50 50)`}
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                markerEnd="url(#coin-cycle-arrow)"
              />
            ))}
          </svg>
          <ol>
            <li>
              <strong>First graded solve</strong>
            </li>
            <li>
              <strong>2-month waiting period</strong>
            </li>
            <li>
              <strong>Second graded solve</strong>
            </li>
            <li>
              <strong>Permanently ungraded</strong>
            </li>
          </ol>
        </figure>
        <p>
          After your first graded solve, grading returns in two months. Practice does not extend
          that wait. After your second graded solve, the puzzle stays ungraded. The second run pays
          and costs ¼ as much.
        </p>
      </section>

      <section className="coinGuideSection" aria-labelledby="attempt-colors-heading">
        <h2 id="attempt-colors-heading">Other Attempts colors</h2>
        <div className="coinAttemptExamples">
          {attemptExamples.map(({ color, result, correct, solved }) => (
            <figure key={result}>
              <figcaption>{result}</figcaption>
              <div className="coinAttemptSample" aria-label={`${result}: example attempt`}>
                <PuzzleAttemptResult
                  color={color}
                  correct={correct}
                  solved={solved ?? correct}
                  move={correct ? "18. d5" : "18. e4"}
                />
                <span>
                  <FontAwesomeIcon icon={faClockRotateLeft} aria-hidden="true" /> 0:18
                </span>
              </div>
            </figure>
          ))}
        </div>
        <p>The move and time always come from the first attempt. Only the color changes.</p>
      </section>

      <details className="coinGuideDetails">
        <summary>More details: resigning, speed bonuses &amp; colors</summary>
        <div>
          <p>
            <strong>Resigning:</strong> Click twice to confirm. It reveals the solution and ends
            your run, with no extra deduction. You must submit a move first unless you’ve solved the
            puzzle before. Comments, explanations, source links, and other attempts stay hidden
            until you solve or resign.
          </p>
          <p>
            <strong>Speed:</strong> Up to +1 coin on your first clean V1–V3 solve under 30 seconds.
            No speed adjustment on retries or returning runs.
          </p>
          <p>
            <strong>Practice:</strong> No rating, coins, solve history, or color changes, including
            on your own unrated puzzles. A practice run stays practice until it ends.
          </p>
          <p>
            <strong>Colors:</strong> Mistakes from earlier graded runs still count. Practice never
            changes your color. Bright green requires both graded solves without any graded
            mistakes.
          </p>
          <p>
            <strong>Penalties:</strong> Total miss deductions stay below twice the first-miss
            penalty. Each deduction gets its own notification; solving pays a separate reward. A
            later solve doesn’t undo your first rating result.
          </p>
        </div>
      </details>

      <section className="coinGuideSection" aria-labelledby="create-puzzle-rewards">
        <h2 id="create-puzzle-rewards">Create puzzles</h2>
        <dl className="coinRuleList">
          {(
            [
              ["Publish a puzzle", PUZZLE_CREATION_REWARDS.base],
              ["Not too simple", PUZZLE_CREATION_REWARDS.complexity],
              ["Clear explanation", PUZZLE_CREATION_REWARDS.explanation],
              ["Great explanation", PUZZLE_CREATION_REWARDS.greatExplanation],
            ] as const
          ).map(([label, amount]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <CoinAmount amount={amount} />
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="coinGuideSection" aria-labelledby="tag-puzzle-rewards">
        <h2 id="tag-puzzle-rewards">Tag puzzles</h2>
        <dl className="coinRuleList">
          <div>
            <dt>Add a visible tag to a puzzle with fewer than 2 tags</dt>
            <dd>
              <CoinAmount amount={0.2} />
            </dd>
          </div>
          <div>
            <dt>First vote below +6 net, or add a visible tag after the first 2</dt>
            <dd>
              <CoinAmount amount={0.1} />
            </dd>
          </div>
          <div>
            <dt>First vote at +6 net or higher</dt>
            <dd>
              <CoinAmount amount={0.01} />
            </dd>
          </div>
        </dl>
        <p>
          No repeat rewards for the same tag, its parents, or subtags. Changing votes earns nothing.
          Only tags you originally submit that remain in the final puzzle earn these rewards on
          approval or publication, together with the creation reward.
        </p>
      </section>

      <section className="coinGuideSection" aria-labelledby="betting-rewards">
        <h2 id="betting-rewards">Betting</h2>
        <p>
          Use Atomic Coins to bet on match and tournament outcomes. Winning bets pay out in coins.
          You can lose the coins you stake.
        </p>
        <Link to="/betting">Browse betting markets</Link>
      </section>

      <div className="coinDailyReward">
        <span>Daily bonus</span>
        <CoinAmount amount={DAILY_COIN_BONUS} />
      </div>
      <p className="coinGuideDisclaimer">
        <FontAwesomeIcon icon={faTriangleExclamation} aria-hidden="true" />
        Cheating will result in a ban from earning prizes.
      </p>
    </div>
  </div>
);
