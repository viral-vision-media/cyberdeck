# Trade Deck: trading with MetaTrader 5 and an AI agent

Trade Deck is Cyberdeck's trading module: full technical and fundamental analysis, four rule-based strategies, risk-managed order sizing with a stop-loss on every trade, an autonomous agent with partial profits, break-even, trailing and time stops, a backtester, a trade journal, an economic calendar and news filter, and an optional AI analyst (chart review, market brief, per-position review) built on Gemini's vision model.

**Read this first.** No strategy, indicator or AI model wins every trade. Trade Deck cannot predict markets and nothing in it is financial advice. What it *does* guarantee is discipline: a stop-loss on every order, a fixed percentage of the account at risk per trade, and hard halts when the daily loss or drawdown limit is reached. Start with the **paper broker** or a **demo** account and only move to real money after you have understood how the agent behaves.

## How the pieces fit together

```
MetaTrader 5  ──(EA: CyberdeckBridge.mq5, local TCP socket)──▶  Cyberdeck server  ◀──  Browser (Trade Deck UI)
   broker · calendar                                            analysis · risk · agent · journal
```

- **Market data, orders and the economic calendar** go through MetaTrader 5 — the terminal you already have with your broker — using MetaTrader's own automation mechanism, an *Expert Advisor* (EA). EAs are the officially supported way to automate MT5; nothing is scraped or impersonated, so there is no "bot detection" to worry about. Your broker's rules on algorithmic trading still apply.
- **The paper broker** needs no account: it trades simulated money on live public crypto prices (Binance spot, read-only) so you can test the whole workflow first. Sentiment and positioning data come from public endpoints; the economic calendar needs MetaTrader or a Finnhub key (see §4).
- **The server** computes the analysis, applies the risk rules, runs the agent loop and keeps the journal in `~/.cyberdeck/server/trading/`.
- **The browser** only displays and sends commands; it never talks to the broker directly.

## 1. Paper trading (no setup)

Open **Trade Deck**. The default broker is **Paper** with 10,000 USD of simulated money:

1. Pick a symbol (BTCUSDT, ETHUSDT, SOLUSDT, …), a timeframe and a strategy.
2. Read the chart (toggle Bollinger, EMA200, Supertrend, Ichimoku, Parabolic SAR and VWAP overlays; switch the lower pane between RSI and MACD), the indicator grid and the four strategy signals.
3. Open the **Fundamentals** panel for sentiment, positioning and the economic calendar.
4. Place a manual ticket (leave *Lots* empty to size by risk), or press **Start agent**.
5. Watch the journal and open positions; **Close all** is the panic button.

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
| Trend | EMA 20 / 50 / 200, ADX(14) with +DI/−DI, Supertrend(10, 3), Parabolic SAR, Ichimoku Kinko Hyo (9, 26, 52) with cloud and Chikou span |
| Momentum | RSI(14), MACD(12,26,9), Stochastic(14,3,3), Stochastic RSI, Williams %R(14), CCI(20), ROC(10) |
| Volume | Volume vs. its 20-bar average, VWAP, Money Flow Index(14), On-Balance Volume trend |
| Volatility | ATR(14) as % of price and its percentile over the last 100 bars, Bollinger Bands(20,2) with squeeze detection, Donchian channel(20) |
| Structure | Market structure (HH/HL/LH/LL swing labels), swing support/resistance (fractals clustered by ATR), classic daily pivots |
| Divergences | Regular bullish/bearish RSI and MACD divergences against price swings |
| Candles | Engulfing, hammer, shooting star, doji variants, spinning top, marubozu, harami, piercing line, dark cloud cover, tweezers, inside bar, three soldiers/crows, morning/evening star, three inside up/down, rising/falling three methods, break of the last swing |
| Multi-timeframe | The higher timeframe (15m→1h, 1h→4h, 4h→1d, …) is analysed separately: its trend, EMA20/50 and RSI feed the confluence score |

The confluence score (−1…+1) adds every vote: ±0.15–0.20 for the EMA stack, ±0.1 for Supertrend and Ichimoku, ±0.05 for Parabolic SAR, MFI and OBV, up to ±0.2 for a divergence, ±0.1 for market structure, ±0.15 for the higher-timeframe trend and the weighted fundamental score (see §4). Every vote is listed in the signal's reasons.

### Strategies

| Strategy | Idea | Entry discipline |
| --- | --- | --- |
| **Confluence** | Weighted votes from trend, momentum, volatility, volume, structure, patterns, levels and fundamentals (score −1…+1) | Trade when |score| ≥ 0.45, the trend read agrees and price is not stretched more than 1 ATR from the fast average |
| **Trend Rider** | EMA alignment + ADX + MACD | Only at value: after a pullback to EMA20 or within 0.5–1 ATR of it — never chasing a stretched move |
| **Range Reversal** | Bollinger extreme + oversold/overbought oscillators + reversal candle | Only when ADX < 25 (range regime); targets the mid-line, then the opposite band |
| **Breakout Hunter** | 20-bar high/low break with volume expansion | Only when the close is within 1 ATR of the broken level (not over-extended) and RSI is not extreme |

Each signal comes with its reasons, a stop and targets, so you can see *why* the agent wants to trade.

## 4. Fundamentals and the news filter

The **Fundamentals** panel (and the agent) combine three public sources:

| Source | What it provides | Where it comes from |
| --- | --- | --- |
| Crypto sentiment | Fear & Greed index (current and 7-day average) | `api.alternative.me` |
| Crypto positioning | Funding rate (annualised), open interest and its 24 h change, long/short account ratio, taker buy/sell ratio, 24 h volume and price change | Binance futures public endpoints |
| Economic calendar | High/medium/low-impact events for the symbol's currencies with actual, forecast and previous values | MetaTrader 5's built-in calendar through the EA, or [Finnhub](https://finnhub.io) with `FINNHUB_API_KEY` for paper mode |

The sentiment score (−1…+1) is **contrarian at extremes** (extreme greed or crowded longs lean short, extreme fear leans long) and **follows order flow** in between (rising open interest with taker buying leans long). It is blended into the confluence score with a configurable weight (default 0.15) and can never flip the sign of a technical score on its own.

**News blackout:** the agent refuses to open new trades within N minutes (default 30) before or after a high-impact event for the symbol's currencies, and the header shows a **NEWS BLACKOUT** badge. Existing positions keep their stops. If no calendar is available (paper mode without a key) the panel says so instead of guessing.

## 5. Risk management (enforced by the server)

| Rule | Default | Limit |
| --- | --- | --- |
| Risk per trade | 0.5 % of balance | 0.05 – 2 % (hard server cap) |
| Stop type | Blend: the tighter of the structural swing (± 0.3 ATR) and 2 × ATR | Blend, ATR only (0.5 – 6 ×), swing, or fixed percent (0.1 – 20 %) |
| Take-profit | 1.5 × risk | 0.5 – 10 × risk |
| Stop-loss on every order | required | cannot be disabled |
| Max open positions | 3 total, 1 per symbol | 1 – 10 |
| Daily-loss halt | 3 % of the day's starting equity | 0.5 – 25 % |
| Max-drawdown halt | 10 % below the session equity peak | 1 – 50 % |
| Daily profit target | off; stops opening new trades once reached | 0 – 100 % |
| Max trades per day | off | 0 – 100 |
| Spread filter | skip entries above 30 points spread | 1 – 500 |
| Volatility filter | off; skips when ATR% is below the minimum or above the maximum | 0 – 10 % / 0 – 20 % |
| News blackout | no new trades 30 min around high-impact events | 0 – 240 min |
| Break-even | move the stop to entry after +1R | on/off, trigger 0.3 – 5R |
| Trailing | stop at 1.5 × ATR behind price after +1R, never loosened | on/off, start 0.3 – 5R, distance 0.5 – 6 × ATR |
| Partial close | bank 50 % of the position at +1R (when it can be split) | on/off, 5 – 90 %, trigger 0.3 – 5R |
| Time stop | off; closes a position that has not reached the break-even trigger after N bars | 0 – 500 bars |
| Cooldown | pause after 3 consecutive losses for 60 minutes | 0 – 10 losses |
| Slippage (MT5) | 30 points deviation on market orders | 1 – 500 |

Position size is computed from the stop distance and the symbol's tick value; if the broker's minimum lot would risk more than 150 % of the budget the trade is skipped, not shrunk. Stops only ever move in the trade's favour.

### Real-money lock

On a **real-money** account the agent and manual tickets stay locked until you type `I UNDERSTAND THE RISKS OF LIVE TRADING` in the Connection tab. The unlock lasts for the current server session only and is never written to disk. The EA also refuses any order without a stop, and Cyberdeck only closes its own positions.

## 6. The agent

Press **Start agent** and the server runs a cycle every 15 seconds (configurable):

1. Refresh the account and open positions; halt if the daily-loss or drawdown limit is hit; stop opening trades when the daily profit target or the trade limit is reached.
2. For each symbol: load 420 candles plus the higher timeframe, refresh the fundamentals, update the price, and manage open positions — time stop, partial profit, break-even, trailing, optional exit on an opposite signal.
3. Once per **completed** candle: evaluate the strategy with the higher-timeframe and fundamental context. On a signal, check every risk rule (including the volatility and news filters), size the position and send the order with stop and target to the broker.
4. Write every decision — including *skipped* trades with the reason — to the journal.

### The AI analyst (optional, needs `GEMINI_API_KEY`)

- **Chart review** — before an order is sent, Cyberdeck renders the trading-timeframe and higher-timeframe charts with the proposed stop and target and asks Gemini's vision model to agree, disagree or abstain. It also reports the patterns it sees, key levels and whether the timeframes conflict.
  - *Advisor* (default): the AI can veto a trade when it disagrees with confidence ≥ 0.6 or flags conflicting timeframes.
  - *Required*: no trade unless the AI agrees with confidence ≥ 0.5 and the timeframes are not conflicting.
  - *Off*: rules only.
- **Market brief** — a text briefing (trend, momentum, levels, fundamentals, event risk, what to watch) written from the numeric snapshot, without an image request.
- **AI check** on an open position — a hold / close / tighten verdict with its reasoning.

The model never decides position size, never removes a stop, and its output is validated as JSON before it is used.

## 7. Backtesting

The **Backtest** tab runs a strategy over up to 1,000 historical candles with next-bar entries, intrabar stop/target checks (stops are assumed to hit first when a bar touches both), break-even/trailing management, the selected stop type and proportional costs in basis points. Results include the equity curve, win rate, profit factor, expectancy in R, average win/loss and maximum drawdown.

A realistic example: on 1,000 hourly BTCUSDT candles the trend strategy was slightly positive with the ATR stop and behind with the swing stop, while the range-reversion and breakout strategies lost on that sample. Use the backtester to compare strategies and stop types and to see how costs change the picture — and remember that a backtest describes the past.

## 8. Configuration reference

| Variable | Default | Purpose |
| --- | --- | --- |
| `CYBERDECK_MT5_HOST` | `127.0.0.1` | Address the EA bridge listens on |
| `CYBERDECK_MT5_PORT` | `7700` | Bridge port |
| `CYBERDECK_MT5_TOKEN` | random per start | Shared secret the EA must present |
| `CYBERDECK_PUBLIC_DATA_URL` | `https://api.binance.com` | Public market data used by the paper broker |
| `FINNHUB_API_KEY` | unset | Economic calendar for paper mode (optional) |
| `GEMINI_API_KEY` | unset | Enables the AI analyst |

## 9. Honest limitations

- The Expert Advisor is plain MQL5 written for MetaTrader 5 build 3000+. It was tested against a protocol-accurate simulator of the terminal, not compiled in this environment; if MetaEditor reports an error, please open an issue with the message. The calendar command uses MetaTrader's calendar functions, which return nothing when a broker does not provide calendar data.
- MT5 must run on a desktop (Windows or Wine). The Android app controls a server that can reach the terminal.
- The agent only reacts on completed candles; very fast markets can move between cycles.
- Broker-specific constraints (minimum stop distance, filling modes, trading sessions) are respected where the terminal reports them; a refused order is journaled with the trade server's message.
- Sentiment and positioning data are public, delayed and can be unavailable (rate limits); when a source fails the panel shows a warning and the agent runs on technicals alone.
- The AI analyst calls the Gemini API, which costs quota and can be wrong. It is a second opinion, not an oracle.
