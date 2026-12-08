import type { ReactNode } from 'react';
import { Card } from '../components/Card';
import { Button, Panel } from '../components/ui';
import { goBack } from '../lib/router';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Panel className="flex flex-col gap-2">
      <h2 className="text-lg font-bold text-yellow-300">{title}</h2>
      <div className="flex flex-col gap-2 text-sm leading-relaxed text-green-50">{children}</div>
    </Panel>
  );
}

/** How to play, written for someone sitting down at the table for the first time. */
export function Rules() {
  return (
    <main className="mx-auto flex max-w-md flex-col gap-3 p-4 pb-10">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-black">How to play</h1>
        <Button variant="secondary" onClick={goBack}>
          Back
        </Button>
      </header>

      <Section title="The basics">
        <p>
          Four players in two teams. Partners sit across from each other. The first team to{' '}
          <b>21 points</b> wins.
        </p>
        <p>
          The deck has 52 cards plus <b>one Joker</b>. Each player gets 6 cards and 6 more go into
          the <b>kitty</b>.
        </p>
      </Section>

      <Section title="1. Bidding">
        <p>
          Starting left of the dealer, everyone gets one chance to bid how many points (1 to 6)
          their team will take. Each bid must be <b>higher</b> than the last. The first bidder can't
          pass. The dealer bids last.
        </p>
        <p>
          <b>6 &amp; Out</b> means you'll take all 6 points. It ends the bidding right away.
        </p>
      </Section>

      <Section title="2. Trump">
        <p>
          The winning bidder picks up the kitty and names <b>trump</b>. Then{' '}
          <b>everyone throws away every card that isn't trump</b>, and the dealer deals everyone
          back up to 6 cards.
        </p>
        <p>
          Trump includes the Joker and the <b>off-jack</b> (the other jack of the same color). From
          highest to lowest:
        </p>
        <div
          className="flex flex-wrap items-end gap-1"
          aria-label="Trump order when hearts are trump"
        >
          {(['JK', 'AH', 'KH', 'QH', 'JH', 'JD', 'TH', '9H', '2H'] as const).map((c) => (
            <Card key={c} card={c} size="sm" />
          ))}
        </div>
        <p className="text-xs text-green-200">
          (Hearts as trump: Joker, A, K, Q, J, J♦, 10, 9 … 2)
        </p>
        <p>
          If the bidder ends up with more than 6 trump, they throw away the extras they don't want.
        </p>
      </Section>

      <Section title="3. Playing tricks">
        <p>
          The bidder leads first, and that first lead <b>must be trump</b>. Everyone plays one card;
          the highest trump wins, or if no trump was played, the highest card of the suit that was
          led. The winner leads next.
        </p>
        <p>
          You must <b>follow suit</b> if you can, but you may <b>always play trump</b> instead.
        </p>
      </Section>

      <Section title="4. Points (6 each hand)">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <b>High</b>: the highest trump played
          </li>
          <li>
            <b>Low</b>: the lowest trump played
          </li>
          <li>
            <b>Jack</b>: the jack of trump
          </li>
          <li>
            <b>Off-Jack</b>: the jack of the same color
          </li>
          <li>
            <b>Joker</b>
          </li>
          <li>
            <b>Game</b>: the most card value taken (10 = 10, A = 4, K = 3, Q = 2, J = 1, Joker = 5).
            Ties go to the bidder's team.
          </li>
        </ul>
        <p>
          Every point goes to the team that <b>captured</b> the card in a trick, not the team that
          played it. Jack, Off-Jack and Joker only count if they were played.
        </p>
      </Section>

      <Section title="5. Scoring">
        <p>
          If the bidding team takes <b>at least</b> what it bid, it scores everything it took.
          Otherwise it is <b>set back</b>: it loses the amount it bid. The other team always scores
          what it took.
        </p>
        <p>
          <b>6 &amp; Out:</b> take all 6 points and you win on the spot (or go back to 0 if your
          score was negative). Miss and you lose 21.
        </p>
        <p>
          If both teams reach 21 on the same hand, <b>the dealer's team goes out</b>.
        </p>
      </Section>

      <Section title="3 players">
        <p>
          Everything above still applies, except that <b>everyone plays for themselves</b>: there
          are no partners, and each player has their own score.
        </p>
        <p>
          Each player is dealt <b>8 cards</b> and the kitty gets 8. After trump is named, everyone
          throws away their non-trump as usual. Anyone, not just the bidder, left holding{' '}
          <b>more than 6 trump</b> picks which extras to throw away. Then everyone is dealt back up
          to 6 and the hand is played as normal.
        </p>
        <p>
          <b>Game</b> goes to whoever has the most game count. A tie that includes the bidder goes
          to the bidder; a tie between the other two is a draw, and nobody gets the point.
        </p>
        <p>
          If more than one player reaches 21 on the same hand, <b>the bidder goes out</b>. If the
          bidder isn't one of them, the higher score wins, and an exact tie is a draw.
        </p>
      </Section>

      <Section title="House tradition">
        <p>
          Before dealing, the dealer may <b>milk</b> the deck 🥛 (it flips the deck over). It
          changes nothing about the odds, but it's tradition.
        </p>
      </Section>
    </main>
  );
}
