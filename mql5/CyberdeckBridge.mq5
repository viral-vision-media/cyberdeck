//+------------------------------------------------------------------+
//| CyberdeckBridge.mq5                                              |
//| Expert Advisor that connects MetaTrader 5 to the Cyberdeck       |
//| Trade Deck module (https://github.com/viral-vision-media/cyberdeck)|
//|                                                                  |
//| What it does                                                     |
//|   - opens an outbound TCP connection to the Cyberdeck server     |
//|   - answers account / symbol / candle / position requests        |
//|   - places market orders WITH mandatory stop-loss, modifies      |
//|     stops and closes positions when Cyberdeck asks               |
//|   - streams fills and account heartbeats back                    |
//|                                                                  |
//| Setup                                                            |
//|   1. Tools -> Options -> Expert Advisors: tick "Allow algorithmic|
//|      trading" and add the Cyberdeck host (e.g. 127.0.0.1) to the |
//|      allowed URL list (the same list is used for sockets).       |
//|   2. Compile this file in MetaEditor (F7).                       |
//|   3. Drag the EA onto any chart. Set Token to the value shown    |
//|      in Cyberdeck -> Trade Deck -> Connection. Enable "Allow     |
//|      Algo Trading" in the toolbar.                               |
//|                                                                  |
//| Safety: the EA only sends orders that include a stop-loss.       |
//| Cyberdeck itself refuses to trade real-money accounts until you  |
//| unlock them explicitly. Start on a demo account.                 |
//+------------------------------------------------------------------+
#property copyright "Cyberdeck contributors"
#property version   "1.20"
#property description "Connects MetaTrader 5 to the Cyberdeck Trade Deck module."

input string InpHost        = "127.0.0.1";  // Cyberdeck server host
input int    InpPort        = 7700;         // Cyberdeck MT5 bridge port
input string InpToken       = "";           // Bridge token (Trade Deck -> Connection)
input long   InpMagic       = 770077;       // Magic number for Cyberdeck orders
input int    InpHeartbeat   = 5;            // Heartbeat seconds
input bool   InpVerbose     = true;         // Print activity to the Experts log

int      g_sock       = -1;
bool     g_authed     = false;
string   g_rx         = "";
datetime g_lastTry    = 0;
datetime g_lastBeat   = 0;
string   g_host       = "";
int      g_port       = 7700;

//+------------------------------------------------------------------+
//| Lifecycle                                                        |
//+------------------------------------------------------------------+
int OnInit()
{
   g_host = InpHost;
   g_port = InpPort;
   if(StringLen(g_host) == 0)
      g_host = "127.0.0.1";
   if(StringLen(StringTrim(InpToken)) == 0 && InpVerbose)
      Print("CyberdeckBridge: no token set. Copy it from Cyberdeck -> Trade Deck -> Connection.");
   EventSetMillisecondTimer(250);
   Connect();
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   DropSocket("EA removed");
}

void OnTimer()
{
   if(g_sock < 0)
   {
      if(TimeLocal() - g_lastTry >= 3)
         Connect();
      return;
   }
   int readable = SocketIsReadable(g_sock);
   if(readable < 0)
   {
      DropSocket("socket error");
      return;
   }
   if(readable > 0)
   {
      uchar buf[];
      int got = SocketRead(g_sock, buf, 65536, 200);
      if(got < 0)
      {
         DropSocket("read error " + IntegerToString(GetLastError()));
         return;
      }
      if(got > 0)
         g_rx += CharArrayToString(buf, 0, got);
      Pump();
   }
   if(TimeLocal() - g_lastBeat >= InpHeartbeat)
   {
      if(!SendLine(HeartbeatMessage()))
         DropSocket("send failed");
      g_lastBeat = TimeLocal();
   }
}

//+------------------------------------------------------------------+
//| Socket plumbing                                                  |
//+------------------------------------------------------------------+
void Connect()
{
   g_lastTry = TimeLocal();
   int s = SocketCreate();
   if(s < 0)
   {
      if(InpVerbose) Print("CyberdeckBridge: SocketCreate failed, error ", GetLastError());
      return;
   }
   if(!SocketConnect(s, g_host, (uint)g_port, 3000))
   {
      int err = GetLastError();
      if(InpVerbose)
         Print("CyberdeckBridge: cannot connect to ", g_host, ":", g_port, " (error ", err,
               "). Is Cyberdeck running, and is the host in the allowed URL list?");
      SocketClose(s);
      return;
   }
   g_sock = s;
   g_authed = true;
   g_rx = "";
   g_lastBeat = TimeLocal();
   if(InpVerbose) Print("CyberdeckBridge: connected to ", g_host, ":", g_port);
   SendLine(HelloMessage());
}

void DropSocket(string why)
{
   if(g_sock >= 0)
      SocketClose(g_sock);
   g_sock = -1;
   g_authed = false;
   g_rx = "";
   if(InpVerbose && StringLen(why) > 0) Print("CyberdeckBridge: disconnected (", why, ")");
}

bool SendLine(string line)
{
   if(g_sock < 0) return(false);
   string payload = line + "\n";
   uchar data[];
   int len = StringToCharArray(payload, data);
   if(len <= 0) return(false);
   int total = len - 1; // drop the terminating null
   int sent = 0;
   while(sent < total)
   {
      uchar part[];
      ArrayCopy(part, data, 0, sent, total - sent);
      int n = SocketSend(g_sock, part, (uint)(total - sent));
      if(n <= 0)
         return(false);
      sent += n;
   }
   return(true);
}

void Pump()
{
   int nl = StringFind(g_rx, "\n");
   while(nl >= 0)
   {
      string line = StringSubstr(g_rx, 0, nl);
      g_rx = StringSubstr(g_rx, nl + 1);
      StringTrim(line);
      if(StringLen(line) > 0)
         HandleCommand(line);
      nl = StringFind(g_rx, "\n");
   }
   if(StringLen(g_rx) > 65536)
      g_rx = "";
}

//+------------------------------------------------------------------+
//| Messages                                                         |
//+------------------------------------------------------------------+
string JStr(string s)
{
   string v = s;
   StringReplace(v, "\\", "\\\\");
   StringReplace(v, "\"", "\\\"");
   StringReplace(v, "\n", " ");
   StringReplace(v, "\r", " ");
   return("\"" + v + "\"");
}

string JNum(double v)
{
   return(DoubleToString(v, 8));
}

string AccountJson()
{
   long mode = AccountInfoInteger(ACCOUNT_TRADE_MODE);
   string modeText = "demo";
   if(mode == ACCOUNT_TRADE_MODE_REAL) modeText = "real";
   else if(mode == ACCOUNT_TRADE_MODE_CONTEST) modeText = "contest";
   string s = "{";
   s += "\"login\":" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + ",";
   s += "\"name\":" + JStr(AccountInfoString(ACCOUNT_NAME)) + ",";
   s += "\"server\":" + JStr(AccountInfoString(ACCOUNT_SERVER)) + ",";
   s += "\"currency\":" + JStr(AccountInfoString(ACCOUNT_CURRENCY)) + ",";
   s += "\"balance\":" + JNum(AccountInfoDouble(ACCOUNT_BALANCE)) + ",";
   s += "\"equity\":" + JNum(AccountInfoDouble(ACCOUNT_EQUITY)) + ",";
   s += "\"marginFree\":" + JNum(AccountInfoDouble(ACCOUNT_MARGIN_FREE)) + ",";
   s += "\"leverage\":" + IntegerToString(AccountInfoInteger(ACCOUNT_LEVERAGE)) + ",";
   s += "\"tradeMode\":\"" + modeText + "\",";
   s += "\"tradeAllowed\":" + (AccountInfoInteger(ACCOUNT_TRADE_ALLOWED) != 0 ? "1" : "0") + ",";
   s += "\"expertAllowed\":" + (AccountInfoInteger(ACCOUNT_TRADE_EXPERT) != 0 ? "1" : "0") + ",";
   s += "\"terminalTradeAllowed\":" + (TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) != 0 ? "1" : "0");
   s += "}";
   return(s);
}

string HelloMessage()
{
   string s = "{\"t\":\"hello\",\"token\":" + JStr(InpToken) + ",\"v\":1,";
   s += "\"terminal\":" + JStr("MetaTrader 5 build " + IntegerToString(TerminalInfoInteger(TERMINAL_BUILD))) + ",";
   s += "\"account\":" + AccountJson();
   s += "}";
   return(s);
}

string HeartbeatMessage()
{
   return("{\"t\":\"hb\",\"account\":" + AccountJson() + "}");
}

void Respond(string id, string json)
{
   SendLine("{\"t\":\"r\",\"id\":" + JStr(id) + ",\"ok\":true,\"result\":" + json + "}");
}

void RespondError(string id, string message)
{
   SendLine("{\"t\":\"r\",\"id\":" + JStr(id) + ",\"ok\":false,\"error\":" + JStr(message) + "}");
}

//+------------------------------------------------------------------+
//| Command dispatch:  id|method|key=value;key=value                 |
//+------------------------------------------------------------------+
void HandleCommand(string line)
{
   string parts[];
   ushort sepPipe = StringGetCharacter("|", 0);
   int n = StringSplit(line, sepPipe, parts);
   if(n < 2)
      return;
   string id = parts[0];
   string method = parts[1];
   string params = (n >= 3 ? parts[2] : "");
   if(InpVerbose) Print("CyberdeckBridge: ", method, " ", params);

   if(method == "account")        { Respond(id, AccountJson()); return; }
   if(method == "symbols")        { CmdSymbols(id); return; }
   if(method == "symbol")         { CmdSymbol(id, Param(params, "symbol")); return; }
   if(method == "rates")          { CmdRates(id, Param(params, "symbol"), Param(params, "tf"), (int)StringToInteger(Param(params, "count"))); return; }
   if(method == "tick")           { CmdTick(id, Param(params, "symbol")); return; }
   if(method == "positions")      { CmdPositions(id); return; }
   if(method == "orders")         { CmdOrders(id); return; }
   if(method == "order")          { CmdOrder(id, params); return; }
   if(method == "close")          { CmdClose(id, (ulong)StringToInteger(Param(params, "ticket")), StringToDouble(Param(params, "lots"))); return; }
   if(method == "modify")         { CmdModify(id, (ulong)StringToInteger(Param(params, "ticket")), StringToDouble(Param(params, "sl")), StringToDouble(Param(params, "tp"))); return; }
   if(method == "closeall")       { CmdCloseAll(id, (long)StringToInteger(Param(params, "magic"))); return; }
   if(method == "calendar")       { CmdCalendar(id, Param(params, "currencies"), (int)StringToInteger(Param(params, "ahead")), (int)StringToInteger(Param(params, "back"))); return; }
   RespondError(id, "unknown method " + method);
}

string Param(string params, string key)
{
   string pairs[];
   ushort sepSemi = StringGetCharacter(";", 0);
   int n = StringSplit(params, sepSemi, pairs);
   for(int i = 0; i < n; i++)
   {
      string kv[];
      ushort sepEq = StringGetCharacter("=", 0);
      if(StringSplit(pairs[i], sepEq, kv) >= 2)
      {
         if(kv[0] == key)
            return(kv[1]);
      }
   }
   return("");
}

string StringTrim(string s)
{
   string v = s;
   StringTrimLeft(v);
   StringTrimRight(v);
   return(v);
}

//+------------------------------------------------------------------+
//| Read-only commands                                               |
//+------------------------------------------------------------------+
void CmdSymbols(string id)
{
   string s = "{\"symbols\":[";
   int total = SymbolsTotal(false);
   int written = 0;
   for(int i = 0; i < total; i++)
   {
      string name = SymbolName(i, false);
      if(StringLen(name) == 0) continue;
      if(SymbolInfoInteger(name, SYMBOL_TRADE_MODE) != SYMBOL_TRADE_MODE_FULL) continue;
      if(written > 0) s += ",";
      s += JStr(name);
      written++;
      if(written >= 500) break;
   }
   s += "]}";
   Respond(id, s);
}

void CmdSymbol(string id, string symbol)
{
   if(!SymbolSelect(symbol, true))
   {
      RespondError(id, "unknown symbol " + symbol);
      return;
   }
   string s = "{";
   s += "\"symbol\":" + JStr(symbol) + ",";
   s += "\"digits\":" + IntegerToString(SymbolInfoInteger(symbol, SYMBOL_DIGITS)) + ",";
   s += "\"point\":" + JNum(SymbolInfoDouble(symbol, SYMBOL_POINT)) + ",";
   s += "\"tickSize\":" + JNum(SymbolInfoDouble(symbol, SYMBOL_TRADE_TICK_SIZE)) + ",";
   s += "\"tickValue\":" + JNum(SymbolInfoDouble(symbol, SYMBOL_TRADE_TICK_VALUE)) + ",";
   s += "\"contractSize\":" + JNum(SymbolInfoDouble(symbol, SYMBOL_TRADE_CONTRACT_SIZE)) + ",";
   s += "\"volumeMin\":" + JNum(SymbolInfoDouble(symbol, SYMBOL_VOLUME_MIN)) + ",";
   s += "\"volumeMax\":" + JNum(SymbolInfoDouble(symbol, SYMBOL_VOLUME_MAX)) + ",";
   s += "\"volumeStep\":" + JNum(SymbolInfoDouble(symbol, SYMBOL_VOLUME_STEP)) + ",";
   s += "\"stopsLevelPoints\":" + IntegerToString(SymbolInfoInteger(symbol, SYMBOL_TRADE_STOPS_LEVEL)) + ",";
   s += "\"spreadPoints\":" + IntegerToString(SymbolInfoInteger(symbol, SYMBOL_SPREAD)) + ",";
   s += "\"swapLong\":" + JNum(SymbolInfoDouble(symbol, SYMBOL_SWAP_LONG)) + ",";
   s += "\"swapShort\":" + JNum(SymbolInfoDouble(symbol, SYMBOL_SWAP_SHORT)) + ",";
   s += "\"marginInitial\":" + JNum(SymbolInfoDouble(symbol, SYMBOL_TRADE_INITIAL_MARGIN)) + ",";
   s += "\"tradeMode\":" + IntegerToString(SymbolInfoInteger(symbol, SYMBOL_TRADE_MODE));
   s += "}";
   Respond(id, s);
}

ENUM_TIMEFRAMES TimeframeOf(string code)
{
   if(code == "m1")  return(PERIOD_M1);
   if(code == "m5")  return(PERIOD_M5);
   if(code == "m15") return(PERIOD_M15);
   if(code == "m30") return(PERIOD_M30);
   if(code == "h4")  return(PERIOD_H4);
   if(code == "d1")  return(PERIOD_D1);
   if(code == "w1")  return(PERIOD_W1);
   return(PERIOD_H1);
}

void CmdRates(string id, string symbol, string tfCode, int count)
{
   if(!SymbolSelect(symbol, true))
   {
      RespondError(id, "unknown symbol " + symbol);
      return;
   }
   if(count < 10) count = 10;
   if(count > 1000) count = 1000;
   MqlRates rates[];
   int copied = CopyRates(symbol, TimeframeOf(tfCode), 0, count, rates);
   if(copied <= 0)
   {
      RespondError(id, "no rates for " + symbol + " (error " + IntegerToString(GetLastError()) + ")");
      return;
   }
   string s = "{\"symbol\":" + JStr(symbol) + ",\"tf\":" + JStr(tfCode) + ",\"candles\":[";
   for(int i = 0; i < copied; i++)
   {
      if(i > 0) s += ",";
      s += "{\"t\":" + IntegerToString((long)rates[i].time) + ",\"o\":" + JNum(rates[i].open) +
           ",\"h\":" + JNum(rates[i].high) + ",\"l\":" + JNum(rates[i].low) + ",\"c\":" + JNum(rates[i].close) +
           ",\"v\":" + JNum((double)rates[i].tick_volume) + "}";
   }
   s += "]}";
   Respond(id, s);
}

void CmdTick(string id, string symbol)
{
   MqlTick tick;
   if(!SymbolInfoTick(symbol, tick))
   {
      RespondError(id, "no tick for " + symbol);
      return;
   }
   Respond(id, "{\"bid\":" + JNum(tick.bid) + ",\"ask\":" + JNum(tick.ask) + ",\"time\":" + IntegerToString((long)tick.time) + "}");
}

string PositionJson(ulong ticket)
{
   if(!PositionSelectByTicket(ticket))
      return("");
   string side = (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY ? "buy" : "sell");
   string s = "{";
   s += "\"ticket\":" + IntegerToString((long)ticket) + ",";
   s += "\"symbol\":" + JStr(PositionGetString(POSITION_SYMBOL)) + ",";
   s += "\"side\":\"" + side + "\",";
   s += "\"volume\":" + JNum(PositionGetDouble(POSITION_VOLUME)) + ",";
   s += "\"openPrice\":" + JNum(PositionGetDouble(POSITION_PRICE_OPEN)) + ",";
   s += "\"sl\":" + JNum(PositionGetDouble(POSITION_SL)) + ",";
   s += "\"tp\":" + JNum(PositionGetDouble(POSITION_TP)) + ",";
   s += "\"profit\":" + JNum(PositionGetDouble(POSITION_PROFIT)) + ",";
   s += "\"swap\":" + JNum(PositionGetDouble(POSITION_SWAP)) + ",";
   s += "\"openTime\":" + IntegerToString((long)PositionGetInteger(POSITION_TIME)) + ",";
   s += "\"magic\":" + IntegerToString((long)PositionGetInteger(POSITION_MAGIC)) + ",";
   s += "\"comment\":" + JStr(PositionGetString(POSITION_COMMENT)) + ",";
   double closePrice = (side == "buy") ? SymbolInfoDouble(PositionGetString(POSITION_SYMBOL), SYMBOL_BID) : SymbolInfoDouble(PositionGetString(POSITION_SYMBOL), SYMBOL_ASK);
   s += "\"currentPrice\":" + JNum(closePrice);
   s += "}";
   return(s);
}

void CmdPositions(string id)
{
   string s = "{\"positions\":[";
   int total = PositionsTotal();
   int written = 0;
   for(int i = 0; i < total; i++)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      string one = PositionJson(ticket);
      if(StringLen(one) == 0) continue;
      if(written > 0) s += ",";
      s += one;
      written++;
   }
   s += "]}";
   Respond(id, s);
}

void CmdOrders(string id)
{
   string s = "{\"orders\":[";
   int total = OrdersTotal();
   int written = 0;
   for(int i = 0; i < total; i++)
   {
      ulong ticket = OrderGetTicket(i);
      if(ticket == 0) continue;
      if(written > 0) s += ",";
      s += "{\"ticket\":" + IntegerToString((long)ticket) + ",\"symbol\":" + JStr(OrderGetString(ORDER_SYMBOL)) +
           ",\"type\":" + IntegerToString(OrderGetInteger(ORDER_TYPE)) + ",\"volume\":" + JNum(OrderGetDouble(ORDER_VOLUME_CURRENT)) +
           ",\"price\":" + JNum(OrderGetDouble(ORDER_PRICE_OPEN)) + ",\"sl\":" + JNum(OrderGetDouble(ORDER_SL)) +
           ",\"tp\":" + JNum(OrderGetDouble(ORDER_TP)) + ",\"magic\":" + IntegerToString((long)OrderGetInteger(ORDER_MAGIC)) + "}";
      written++;
   }
   s += "]}";
   Respond(id, s);
}

//+------------------------------------------------------------------+
//| Trading commands                                                 |
//+------------------------------------------------------------------+
string ResultJson(bool sent, const MqlTradeResult &res)
{
   string s = "{\"retcode\":" + IntegerToString((long)res.retcode) + ",\"message\":" + JStr(TradeMessage(res.retcode, res.comment));
   bool ok = (sent && (res.retcode == TRADE_RETCODE_DONE || res.retcode == TRADE_RETCODE_DONE_PARTIAL || res.retcode == TRADE_RETCODE_PLACED));
   if(ok)
   {
      s += ",\"ok\":true,\"deal\":" + IntegerToString((long)res.deal) + ",\"order\":" + IntegerToString((long)res.order) +
           ",\"price\":" + JNum(res.price) + ",\"volume\":" + JNum(res.volume);
      if(res.deal > 0 && HistoryDealSelect(res.deal))
         s += ",\"position\":" + IntegerToString(HistoryDealGetInteger(res.deal, DEAL_POSITION_ID));
   }
   else
      s += ",\"ok\":false";
   s += "}";
   return(s);
}

string TradeMessage(uint retcode, string detail)
{
   string text = "";
   if(retcode == TRADE_RETCODE_DONE) text = "Done";
   else if(retcode == TRADE_RETCODE_DONE_PARTIAL) text = "Done (partial fill)";
   else if(retcode == TRADE_RETCODE_PLACED) text = "Order placed";
   else if(retcode == TRADE_RETCODE_INVALID_STOPS) text = "Invalid stops: too close to the price or wrong side";
   else if(retcode == TRADE_RETCODE_INVALID_VOLUME) text = "Invalid volume";
   else if(retcode == TRADE_RETCODE_NO_MONEY) text = "Not enough money";
   else if(retcode == TRADE_RETCODE_MARKET_CLOSED) text = "Market is closed";
   else if(retcode == TRADE_RETCODE_TRADE_DISABLED) text = "Trading is disabled for this symbol";
   else if(retcode == TRADE_RETCODE_REQUOTE) text = "Requote";
   else if(retcode == TRADE_RETCODE_PRICE_CHANGED) text = "Price changed";
   else if(retcode == TRADE_RETCODE_PRICE_OFF) text = "No quotes to process the request";
   else if(retcode == TRADE_RETCODE_TOO_MANY_REQUESTS) text = "Too many requests";
   else if(retcode == TRADE_RETCODE_CONNECTION) text = "No connection to the trade server";
   else if(retcode == TRADE_RETCODE_LIMIT_POSITIONS) text = "Position limit reached";
   else if(retcode == TRADE_RETCODE_LIMIT_VOLUME) text = "Volume limit reached";
   else if(retcode == TRADE_RETCODE_INVALID_FILL) text = "Unsupported filling mode";
   else if(retcode == TRADE_RETCODE_FROZEN) text = "Order or position frozen";
   else if(retcode == TRADE_RETCODE_POSITION_CLOSED) text = "Position already closed";
   else if(retcode == TRADE_RETCODE_NO_CHANGES) text = "No changes";
   else text = "Trade server refused the request";
   if(StringLen(detail) > 0) text += " (" + detail + ")";
   return(text);
}

double NormalizeVolume(string symbol, double lots)
{
   double step = SymbolInfoDouble(symbol, SYMBOL_VOLUME_STEP);
   double minv = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MIN);
   double maxv = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MAX);
   double v = lots;
   if(step > 0.0)
      v = MathFloor(lots / step + 0.0000001) * step;
   if(v < minv)
      v = 0.0;
   if(maxv > 0.0 && v > maxv)
      v = maxv;
   return(NormalizeDouble(v, 8));
}

ENUM_ORDER_TYPE_FILLING FillingFor(string symbol)
{
   long modes = SymbolInfoInteger(symbol, SYMBOL_FILLING_MODE);
   if((modes & SYMBOL_FILLING_FOK) != 0) return(ORDER_FILLING_FOK);
   if((modes & SYMBOL_FILLING_IOC) != 0) return(ORDER_FILLING_IOC);
   return(ORDER_FILLING_RETURN);
}

void CmdOrder(string id, string params)
{
   string symbol = Param(params, "symbol");
   string side   = Param(params, "side");
   double lots   = StringToDouble(Param(params, "lots"));
   double sl     = StringToDouble(Param(params, "sl"));
   double tp     = StringToDouble(Param(params, "tp"));
   string comment = Param(params, "comment");
   long magic    = StringToInteger(Param(params, "magic"));
   if(magic == 0) magic = InpMagic;

   if(!SymbolSelect(symbol, true)) { RespondError(id, "unknown symbol " + symbol); return; }
   if(sl <= 0.0)                   { RespondError(id, "refused: every Cyberdeck order needs a stop-loss"); return; }
   if(lots <= 0.0)                 { RespondError(id, "refused: volume must be positive"); return; }

   MqlTick tick;
   if(!SymbolInfoTick(symbol, tick)) { RespondError(id, "no tick for " + symbol); return; }
   bool isBuy = (side == "buy");
   double price = isBuy ? tick.ask : tick.bid;
   // Reject stops on the wrong side or inside the broker's minimum distance.
   if(isBuy && sl >= price)  { RespondError(id, "refused: stop must be below the price for a buy"); return; }
   if(!isBuy && sl <= price) { RespondError(id, "refused: stop must be above the price for a sell"); return; }
   double minDistance = (double)SymbolInfoInteger(symbol, SYMBOL_TRADE_STOPS_LEVEL) * SymbolInfoDouble(symbol, SYMBOL_POINT);
   if(MathAbs(price - sl) < minDistance)
   {
      RespondError(id, "refused: stop is inside the broker's minimum distance (" + DoubleToString(minDistance, (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS)) + ")");
      return;
   }

   MqlTradeRequest req;
   MqlTradeResult res;
   ZeroMemory(req);
   ZeroMemory(res);
   req.action = TRADE_ACTION_DEAL;
   req.symbol = symbol;
   req.volume = NormalizeVolume(symbol, lots);
   if(req.volume <= 0.0)             { RespondError(id, "refused: volume below the symbol minimum"); return; }
   req.type = (isBuy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL);
   req.price = NormalizeDouble(price, (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS));
   req.sl = NormalizeDouble(sl, (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS));
   req.tp = (tp > 0.0 ? NormalizeDouble(tp, (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS)) : 0.0);
   long deviation = StringToInteger(Param(params, "deviation"));
   if(deviation <= 0 || deviation > 1000)
      deviation = 30;
   req.deviation = (ulong)deviation;
   req.magic = (ulong)magic;
   req.comment = StringSubstr(comment, 0, 24);
   req.type_filling = FillingFor(symbol);
   req.type_time = ORDER_TIME_GTC;

   bool sent = OrderSend(req, res);
   Respond(id, ResultJson(sent, res));
}

//+------------------------------------------------------------------+
//| Close a position by ticket. lots > 0 and below the position      |
//| volume closes only that part (the engine's partial-profit rule).  |
//+------------------------------------------------------------------+
void CmdClose(string id, ulong ticket, double lots)
{
   if(!PositionSelectByTicket(ticket)) { RespondError(id, "position not found"); return; }
   string symbol = PositionGetString(POSITION_SYMBOL);
   bool isBuy = (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY);
   double volume = PositionGetDouble(POSITION_VOLUME);
   double minVol = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MIN);
   double closeVolume = volume;
   if(lots > 0.0 && lots < volume)
   {
      closeVolume = NormalizeVolume(symbol, lots);
      if(closeVolume < minVol)
      {
         RespondError(id, "refused: the partial volume is below the symbol minimum");
         return;
      }
      if(NormalizeVolume(symbol, volume - closeVolume) < minVol)
      {
         RespondError(id, "refused: the remaining position would be below the symbol minimum");
         return;
      }
   }
   MqlTick tick;
   if(!SymbolInfoTick(symbol, tick)) { RespondError(id, "no tick for " + symbol); return; }

   MqlTradeRequest req;
   MqlTradeResult res;
   ZeroMemory(req);
   ZeroMemory(res);
   req.action = TRADE_ACTION_DEAL;
   req.position = ticket;
   req.symbol = symbol;
   req.volume = closeVolume;
   req.type = (isBuy ? ORDER_TYPE_SELL : ORDER_TYPE_BUY);
   req.price = (isBuy ? tick.bid : tick.ask);
   req.deviation = 30;
   req.magic = (ulong)PositionGetInteger(POSITION_MAGIC);
   req.type_filling = FillingFor(symbol);
   req.type_time = ORDER_TIME_GTC;

   bool sent = OrderSend(req, res);
   Respond(id, ResultJson(sent, res));
}

//+------------------------------------------------------------------+
//| MetaTrader's built-in economic calendar. Event times are given in |
//| trade-server time, so they are converted to UTC epoch seconds.    |
//| Values are stored multiplied by 1,000,000; an unset value is      |
//| LONG_MIN and is left out of the JSON.                            |
//+------------------------------------------------------------------+
string ImportanceName(ENUM_CALENDAR_EVENT_IMPORTANCE imp)
{
   if(imp == CALENDAR_IMPORTANCE_HIGH)     return("high");
   if(imp == CALENDAR_IMPORTANCE_MODERATE) return("medium");
   return("low");
}

void CmdCalendar(string id, string currencies, int aheadHours, int backHours)
{
   if(backHours < 0)     backHours = 24;
   if(backHours > 168)   backHours = 168;
   if(aheadHours <= 0)   aheadHours = 72;
   if(aheadHours > 336)  aheadHours = 336;

   string list[];
   ushort sepComma = StringGetCharacter(",", 0);
   int nCur = StringSplit(currencies, sepComma, list);
   if(nCur <= 0)
   {
      Respond(id, "{\"events\":[]}");
      return;
   }

   datetime nowSrv = TimeTradeServer();
   datetime from   = nowSrv - backHours * 3600;
   datetime to     = nowSrv + aheadHours * 3600;
   int offset = (int)(nowSrv - TimeGMT());          // trade-server time minus UTC, in seconds
   if(offset > 14 * 3600 || offset < -12 * 3600)   // implausible clock: assume the server runs on UTC
      offset = 0;

   string s = "{\"events\":[";
   bool first = true;
   int failed = 0;
   int lastError = 0;
   for(int c = 0; c < nCur; c++)
   {
      string cur = StringTrim(list[c]);
      if(StringLen(cur) != 3)
         continue;
      MqlCalendarValue values[];
      ResetLastError();
      int count = CalendarValueHistory(values, from, to, NULL, cur);
      if(count < 0)
      {
         failed++;
         lastError = GetLastError();
         continue;
      }
      for(int i = 0; i < count; i++)
      {
         MqlCalendarEvent event;
         if(!CalendarEventById(values[i].event_id, event))
            continue;
         if(event.importance == CALENDAR_IMPORTANCE_NONE || StringLen(event.name) <= 0)
            continue;
         MqlCalendarCountry country;
         if(!CalendarCountryById(event.country_id, country))
            continue;
         if(!first)
            s += ",";
         first = false;
         s += "{\"time\":" + IntegerToString((long)(values[i].time - offset));
         s += ",\"currency\":" + JStr(country.currency);
         s += ",\"country\":" + JStr(country.name);
         s += ",\"name\":" + JStr(event.name);
         s += ",\"importance\":" + JStr(ImportanceName(event.importance));
         if(values[i].actual_value != LONG_MIN)
            s += ",\"actual\":" + JNum((double)values[i].actual_value / 1000000.0);
         if(values[i].forecast_value != LONG_MIN)
            s += ",\"forecast\":" + JNum((double)values[i].forecast_value / 1000000.0);
         if(values[i].prev_value != LONG_MIN)
            s += ",\"previous\":" + JNum((double)values[i].prev_value / 1000000.0);
         s += ",\"id\":" + IntegerToString((long)values[i].id);
         s += "}";
      }
   }
   s += "]";
   if(first && failed > 0)
      s += ",\"error\":" + JStr("calendar unavailable: " + IntegerToString(failed) + " currency queries failed, MetaTrader error " + IntegerToString(lastError) + " (the broker may not provide the calendar)");
   s += "}";
   Respond(id, s);
}

void CmdModify(string id, ulong ticket, double sl, double tp)
{
   if(!PositionSelectByTicket(ticket)) { RespondError(id, "position not found"); return; }
   string symbol = PositionGetString(POSITION_SYMBOL);
   if(sl <= 0.0) { RespondError(id, "refused: the stop-loss cannot be removed"); return; }
   MqlTick tick;
   if(!SymbolInfoTick(symbol, tick)) { RespondError(id, "no tick for " + symbol); return; }
   bool isBuy = (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY);
   if(isBuy && sl >= tick.bid)  { RespondError(id, "refused: stop must be below the price for a buy"); return; }
   if(!isBuy && sl <= tick.ask) { RespondError(id, "refused: stop must be above the price for a sell"); return; }

   MqlTradeRequest req;
   MqlTradeResult res;
   ZeroMemory(req);
   ZeroMemory(res);
   req.action = TRADE_ACTION_SLTP;
   req.position = ticket;
   req.symbol = symbol;
   int digits = (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS);
   req.sl = NormalizeDouble(sl, digits);
   req.tp = (tp > 0.0 ? NormalizeDouble(tp, digits) : PositionGetDouble(POSITION_TP));

   bool sent = OrderSend(req, res);
   Respond(id, ResultJson(sent, res));
}

void CmdCloseAll(string id, long magic)
{
   int closed = 0;
   int failed = 0;
   // Collect tickets first: the position list changes while closing.
   ulong tickets[];
   int total = PositionsTotal();
   for(int i = 0; i < total; i++)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      if(magic != 0 && PositionGetInteger(POSITION_MAGIC) != magic) continue;
      int size = ArraySize(tickets);
      ArrayResize(tickets, size + 1);
      tickets[size] = ticket;
   }
   for(int i = 0; i < ArraySize(tickets); i++)
   {
      ulong ticket = tickets[i];
      if(!PositionSelectByTicket(ticket)) continue;
      string symbol = PositionGetString(POSITION_SYMBOL);
      bool isBuy = (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY);
      MqlTick tick;
      if(!SymbolInfoTick(symbol, tick)) { failed++; continue; }
      MqlTradeRequest req;
      MqlTradeResult res;
      ZeroMemory(req);
      ZeroMemory(res);
      req.action = TRADE_ACTION_DEAL;
      req.position = ticket;
      req.symbol = symbol;
      req.volume = PositionGetDouble(POSITION_VOLUME);
      req.type = (isBuy ? ORDER_TYPE_SELL : ORDER_TYPE_BUY);
      req.price = (isBuy ? tick.bid : tick.ask);
      req.deviation = 50;
      req.magic = (ulong)PositionGetInteger(POSITION_MAGIC);
      req.type_filling = FillingFor(symbol);
      req.type_time = ORDER_TIME_GTC;
      if(OrderSend(req, res) && (res.retcode == TRADE_RETCODE_DONE || res.retcode == TRADE_RETCODE_DONE_PARTIAL))
         closed++;
      else
         failed++;
   }
   Respond(id, "{\"closed\":" + IntegerToString(closed) + ",\"failed\":" + IntegerToString(failed) + "}");
}

//+------------------------------------------------------------------+
//| Stream fills back to Cyberdeck                                   |
//+------------------------------------------------------------------+
void OnTradeTransaction(const MqlTradeTransaction &trans, const MqlTradeRequest &request, const MqlTradeResult &result)
{
   if(trans.type != TRADE_TRANSACTION_DEAL_ADD) return;
   if(!HistoryDealSelect(trans.deal)) return;
   long entry = HistoryDealGetInteger(trans.deal, DEAL_ENTRY);
   string entryText = "other";
   if(entry == DEAL_ENTRY_IN) entryText = "in";
   else if(entry == DEAL_ENTRY_OUT || entry == DEAL_ENTRY_OUT_BY || entry == DEAL_ENTRY_INOUT) entryText = "out";
   string side = (HistoryDealGetInteger(trans.deal, DEAL_TYPE) == DEAL_TYPE_BUY ? "buy" : "sell");
   string s = "{\"t\":\"ev\",\"ev\":\"deal\",\"data\":{";
   s += "\"ticket\":" + IntegerToString(HistoryDealGetInteger(trans.deal, DEAL_POSITION_ID)) + ",";
   s += "\"symbol\":" + JStr(HistoryDealGetString(trans.deal, DEAL_SYMBOL)) + ",";
   s += "\"side\":\"" + side + "\",";
   s += "\"entry\":\"" + entryText + "\",";
   s += "\"volume\":" + JNum(HistoryDealGetDouble(trans.deal, DEAL_VOLUME)) + ",";
   s += "\"price\":" + JNum(HistoryDealGetDouble(trans.deal, DEAL_PRICE)) + ",";
   s += "\"profit\":" + JNum(HistoryDealGetDouble(trans.deal, DEAL_PROFIT)) + ",";
   s += "\"magic\":" + IntegerToString((long)HistoryDealGetInteger(trans.deal, DEAL_MAGIC));
   s += "}}";
   SendLine(s);
}
//+------------------------------------------------------------------+
