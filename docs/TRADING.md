# Trade Deck: trading with MetaTrader 5 and an AI agent

Trade Deck is Cyberdeck's trading module: technical analysis, four rule-based strategies, risk-managed order sizing with a stop-loss on every trade, an autonomous agent you can start and stop, a backtester, a trade journal and an optional AI chart review with Gemini's vision model.

**Read this first.** No strategy, indicator or AI model wins every trade. Trade Deck cannot predict markets and nothing in it is financial advice. What it *does* guarantee is discipline: a stop-loss on every order, a fixed percentage of the account at risk per trade, and hard halts when the daily loss or drawdown limit is reached. Start with the **paper broker** or a **demo** account and only move to real money after you have understood how the agent behaves.

## How the pieces fit together

```
MetaTrader 5  ──(EA: CyberdeckBridge.mq5, local TCP socket)──▶  Cyberdeck server  ◀──  Browser (Trade Deck UI)
   broker                                                       analysis · risk · agent · journal
```

- **Market data and orders** go through MetaTrader 5 — the terminal you already have with your broker — using MetaTrader's own automation mechanism, an *Expert Advisor* (EA). EAs are the officially supported way to automate MT5; nothing is scraped or impersonated, so there is no "bot detection" to worry about. Your broker's rules on algorithmic trading still apply.
- **The paper broker** needs no account: it trades simulated money on live public crypto prices (Binance spot, read-only) so you can test the whole workflow first.
- **The server** computes the analysis, applies the risk rules, runs the agent loop and keeps the journal in `~/.cyberdeck/server/trading/`.
- **The browser** only displays and sends commands; it never talks to the broker directly.

## 1. Paper trading (no setup)

Open **Trade Deck**. The default broker is **Paper** with 10,000 USD of simulated money:

1. Pick a symbol (BTCUSDT, ETHUSDT, SOLUSDT, …), a timeframe and a strategy.
2. Read the chart, the indicator summary and the four strategy signals.
3. Place a manual ticket (leave *Lots* empty to size by risk), or press **Start agent**.
4. Watch the journal and open positions; **Close all** is the panic button.

Paper fills include a spread/slippage cost, every position needs a stop, and stops and targets are honoured on the next price update.

## 2. Connecting MetaTrader 5

Requirements: MetaTrader 5 running on the same machine as Cyberdeck (Windows, or Linux through Wine) or on a machine Cyberdeck can reach, and a **demo** account to begin with.

1. In MT5: **Tools → Options → Expert Advisors** → tick *Allow algorithmic trading* and add the Cyberdeck host (`127.0.0.1` when both run on the same machine) to the list of allowed URLs. The terminal checks socket connections against this same list.
2. Open `mql5/CyberdeckBridge.mq5` from the Cyberdeck folder in **MetaEditor** and press **F7** to compile it (one file, no dependencies).
3. Drag the compiled **CyberdeckBridge** EA onto any chart. Set the inputs:
   - **Host** / **Port**: the address shown in Cyberdeck → Trade Deck → **Connection** (default `127.0.0.1:7700`).
   - **Token**: copy the token from the same panel (it is generated when the server starts, or set `CYBERDECK_MT5_TOKEN` to a fixed value).
   - **Magic**: leave at the default. Cyberdeck only closes positions carrying this magic number, so your own manual trades in MT5 are never touched.
4. Enable **Algo Trading** in the MT5 toolbar. The Experts log should print `CyberdeckBridge: connected`.
5. In Cyberdeck → Trade Deck → **Connection**, switch the active broker to **Metatrader 5**. The header shows the account number, the server and **DEMO** or **REAL MONEY**.

If the EA cannot connect, check the Experts log: error 5276/5277 usually means the host is missing from the allowed URL list; "connection refused" means Cyberdeck is not running or the port differs.

## 3. Technical analysis

Every completed candle is analysed with standard, hand-verified indicators:

| Group | Indicators |
| --- | --- |
| Trend | EMA 20 / 50 / 200, ADX(14) with +DI/−DI |
| Momentum | RSI(14), MACD(12,26,9), Stochastic(14,3,3), ROC(10) |
| Volatility | ATR(14), Bollinger Bands(20,2) |
| Volume | Volume vs. its 20-bar average, VWAP |
| Structure | Swing support/resistance (fractals clustered by ATR), classic daily pivots |
| Candles | Engulfing, hammer, shooting star, doji, inside bar, three soldiers/crows, morning/evening star |

### Strategies

| Strategy | Idea | Entry discipline |
| --- | --- | --- |
| **Confluence** | Weighted votes from trend, momentum, volatility, volume, patterns and levels (score −1…+1) | Trade when |score| ≥ 0.45, the trend read agrees and price is not stretched more than 1 ATR from the fast average |
| **Trend Rider** | EMA alignment + ADX + MACD | Only at value: after a pullback to EMA20 or within 0.5–1 ATR of it — never chasing a stretched move |
| **Range Reversal** | Bollinger extreme + oversold/overbought oscillators + reversal candle | Only when ADX < 25 (range regime); targets the mid-line, then the opposite band |
| **Breakout Hunter** | 20-bar high/low break with volume expansion | Only when the close is within 1 ATR of the broken level (not over-extended) and RSI is not extreme |

Each signal comes with its reasons, a stop and targets, so you can see *why* the agent wants to trade.

## 4. Risk management (enforced by the server)

| Rule | Default | Limit |
| --- | --- | --- |
| Risk per trade | 0.5 % of balance | 0.05 – 2 % (hard server cap) |
| Stop distance | max(structural swing ± 0.3 ATR, 2 × ATR) | 0.5 – 6 × ATR |
| Take-profit | 1.5 × risk | 0.5 – 10 × risk |
| Stop-loss on every order | required | cannot be disabled |
| Max open positions | 3 total, 1 per symbol | 1 – 10 |
| Daily-loss halt | 3 % of the day's starting equity | 0.5 – 25 % |
| Max-drawdown halt | 10 % below the session equity peak | 1 – 50 % |
| Spread filter | skip entries above 30 points spread | 1 – 500 |
| Break-even | move the stop to entry after +1R | on/off |
| Trailing | chandelier stop at 1.5 × ATR after +1R, never loosened | on/off |
| Cooldown | pause after 3 consecutive losses for 60 minutes | 0 – 10 losses |

Position size is computed from the stop distance and the symbol's tick value; if the broker's minimum lot would risk more than 150 % of the budget the trade is skipped, not shrunk.

### Real-money lock

On a **real-money** account the agent and manual tickets stay locked until you type `I UNDERSTAND THE RISKS OF LIVE TRADING` in the Connection tab. The unlock lasts for the current server session only and is never written to disk. The EA also refuses any order without a stop, and Cyberdeck only closes its own positions.

## 5. The agent

Press **Start agent** and the server runs a cycle every 15 seconds (configurable):

1. Refresh the account and open positions; halt if the daily-loss or drawdown limit is hit.
2. For each symbol: load 420 candles, update the price, manage open positions (break-even, trailing, optional exit on an opposite signal).
3. Once per **completed** candle: evaluate the strategy. On a signal, check every risk rule, size the position and send the order with stop and target to the broker.
4. Write every decision — including *skipped* trades with the reason — to the journal.

**AI review** (optional, needs `GEMINI_API_KEY`): before an order is sent, Cyberdeck renders the chart with the proposed stop and target, and asks Gemini's vision model to agree, disagree or abstain.

- *Advisor* (default): the AI can veto a trade when it disagrees with confidence ≥ 0.6.
- *Required*: no trade unless the AI agrees with confidence ≥ 0.5.
- *Off*: rules only.

The model never decides position size, never removes a stop, and its output is validated as JSON before it is used.

## 6. Backtesting

The **Backtest** tab runs a strategy over up to 1,000 historical candles with next-bar entries, intrabar stop/target checks (stops are assumed to hit first when a bar touches both), break-even/trailing management and proportional costs in basis points. Results include the equity curve, win rate, profit factor, expectancy in R, average win/loss and maximum drawdown.

A realistic example: on 1,000 hourly BTCUSDT candles the trend strategy was slightly positive while the range-reversion and breakout strategies lost on that sample. Use the backtester to compare strategies and to see how costs change the picture — and remember that a backtest describes the past.

## 7. Configuration reference

| Variable | Default | Purpose |
| --- | --- | --- |
| `CYBERDECK_MT5_HOST` | `127.0.0.1` | Address the EA bridge listens on |
| `CYBERDECK_MT5_PORT` | `7700` | Bridge port |
| `CYBERDECK_MT5_TOKEN` | random per start | Shared secret the EA must present |
| `CYBERDECK_PUBLIC_DATA_URL` | `https://api.binance.com` | Public market data used by the paper broker |

## 8. Honest limitations

- The Expert Advisor is plain MQL5 written for MetaTrader 5 build 3000+. It was tested against a protocol-accurate simulator of the terminal, not compiled in this environment; if MetaEditor reports an error, please open an issue with the message.
- MT5 must run on a desktop (Windows or Wine). The Android app controls a server that can reach the terminal.
- The agent only reacts on completed candles; very fast markets can move between cycles.
- Broker-specific constraints (minimum stop distance, filling modes, trading sessions) are respected where the terminal reports them; a refused order is journaled with the trade server's message.
- The AI review calls the Gemini API, which costs quota and can be wrong. It is a second opinion, not an oracle.
