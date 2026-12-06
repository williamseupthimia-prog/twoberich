//+------------------------------------------------------------------+
//| TWOBERICH MT5 Market Data Bridge                                 |
//| Publishes real candles from the attached MT5 terminal to the     |
//| TWOBERICH cloud connector. This EA does NOT place or modify trades.|
//+------------------------------------------------------------------+
#property strict
#property version   "1.00"
#property description "Streams MT5 candles to TWOBERICH. No order execution."

input string BridgeURL = "https://twoberich-mt5-bridge.onrender.com";
input string IngestToken = "PASTE_YOUR_TWOBERICH_TOKEN_HERE";
input string PublishSymbol = "";       // Blank = chart symbol, e.g. ZECUSD
input int    BarsToSend = 500;          // Initial history per timeframe
input int    PublishIntervalSeconds = 2;

ENUM_TIMEFRAMES Frames[5] = {PERIOD_M1, PERIOD_M5, PERIOD_M15, PERIOD_H1, PERIOD_H4};
bool InitialHistorySent = false;
string ActiveSymbol = "";
datetime LastSend = 0;

//+------------------------------------------------------------------+
string TfName(ENUM_TIMEFRAMES tf)
{
   switch(tf)
   {
      case PERIOD_M1:  return "M1";
      case PERIOD_M5:  return "M5";
      case PERIOD_M15: return "M15";
      case PERIOD_H1:  return "H1";
      case PERIOD_H4:  return "H4";
   }
   return "UNKNOWN";
}

//+------------------------------------------------------------------+
string BuildFrame(ENUM_TIMEFRAMES tf, bool full, bool &ok)
{
   ok = false;
   int wanted = full ? MathMax(100, MathMin(BarsToSend, 2000)) : 2;
   MqlRates rates[];
   ArraySetAsSeries(rates, true);
   int copied = CopyRates(ActiveSymbol, tf, 0, wanted, rates);
   if(copied <= 0)
      return "";

   MqlTick tick;
   ZeroMemory(tick);
   SymbolInfoTick(ActiveSymbol, tick);

   int digits = (int)SymbolInfoInteger(ActiveSymbol, SYMBOL_DIGITS);
   double point = SymbolInfoDouble(ActiveSymbol, SYMBOL_POINT);

   string json = "{";
   json += "\"full\":" + (full ? "true" : "false");
   json += ",\"digits\":" + IntegerToString(digits);
   json += ",\"point\":" + DoubleToString(point, digits);
   json += ",\"bid\":" + DoubleToString(tick.bid, digits);
   json += ",\"ask\":" + DoubleToString(tick.ask, digits);
   json += ",\"last\":" + DoubleToString(tick.last > 0 ? tick.last : tick.bid, digits);
   json += ",\"bars\":[";

   int emitted = 0;
   // With series indexing, the highest index is the oldest copied bar.
   // Send chronological order so the receiver can merge by candle time.
   for(int i = copied - 1; i >= 0; i--)
   {
      if(emitted > 0) json += ",";
      json += "{";
      json += "\"time\":" + IntegerToString((long)rates[i].time);
      json += ",\"open\":" + DoubleToString(rates[i].open, digits);
      json += ",\"high\":" + DoubleToString(rates[i].high, digits);
      json += ",\"low\":" + DoubleToString(rates[i].low, digits);
      json += ",\"close\":" + DoubleToString(rates[i].close, digits);
      json += ",\"tick_volume\":" + IntegerToString((long)rates[i].tick_volume);
      json += "}";
      emitted++;
   }
   json += "]}";
   ok = (emitted > 0);
   return json;
}

//+------------------------------------------------------------------+
bool Publish()
{
   bool full = !InitialHistorySent;
   string framesJson = "";
   int added = 0;

   for(int i = 0; i < ArraySize(Frames); i++)
   {
      bool ok = false;
      string frameJson = BuildFrame(Frames[i], full, ok);
      if(!ok) continue;

      if(added > 0) framesJson += ",";
      framesJson += "\"" + TfName(Frames[i]) + "\":" + frameJson;
      added++;
   }

   if(added == 0)
   {
      Print("TWOBERICH bridge: no candle data yet for ", ActiveSymbol);
      return false;
   }

   string body = "{\"symbol\":\"" + ActiveSymbol + "\",\"timeframes\":{" + framesJson + "}}";
   char data[];
   int bytes = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(bytes <= 1)
   {
      Print("TWOBERICH bridge: could not encode request body.");
      return false;
   }
   ArrayResize(data, bytes - 1);

   char result[];
   string resultHeaders;
   string headers = "Content-Type: application/json\r\n";
   headers += "Authorization: Bearer " + IngestToken + "\r\n";

   string url = BridgeURL;
   while(StringLen(url) > 0 && StringSubstr(url, StringLen(url) - 1, 1) == "/")
      url = StringSubstr(url, 0, StringLen(url) - 1);
   url += "/api/mt5/ingest";

   ResetLastError();
   int status = WebRequest("POST", url, headers, 10000, data, result, resultHeaders);
   if(status == -1)
   {
      Print("TWOBERICH bridge WebRequest failed. Error ", GetLastError(),
            ". Add ", BridgeURL, " to MT5 Tools > Options > Expert Advisors > Allow WebRequest.");
      return false;
   }

   string response = CharArrayToString(result, 0, -1, CP_UTF8);
   if(status >= 200 && status < 300)
   {
      if(StringFind(response, "\"need_full_history\":true") >= 0)
      {
         InitialHistorySent = false;
         Print("TWOBERICH bridge: cloud cache needs full candle history; resending history on the next timer cycle.");
      }
      else
      {
         InitialHistorySent = true;
      }
      Print("TWOBERICH bridge: ", ActiveSymbol, " candles published. HTTP ", status, ". ", response);
      return true;
   }

   Print("TWOBERICH bridge: HTTP ", status, ". Response: ", response);
   return false;
}

//+------------------------------------------------------------------+
int OnInit()
{
   ActiveSymbol = (StringLen(PublishSymbol) > 0 ? PublishSymbol : _Symbol);
   if(!SymbolSelect(ActiveSymbol, true))
   {
      Print("TWOBERICH bridge: unable to select symbol ", ActiveSymbol,
            ". Confirm the exact Deriv MT5 symbol name in Market Watch.");
      return INIT_FAILED;
   }

   if(StringFind(IngestToken, "PASTE_YOUR_") == 0)
   {
      Print("TWOBERICH bridge: set IngestToken in the EA inputs before starting.");
      return INIT_PARAMETERS_INCORRECT;
   }

   int interval = MathMax(1, MathMin(PublishIntervalSeconds, 30));
   EventSetTimer(interval);
   Print("TWOBERICH MT5 bridge ready for ", ActiveSymbol,
         ". Publishing M1, M5, M15, H1 and H4. No trades will be placed.");
   Print("Allow WebRequest for: ", BridgeURL);
   return INIT_SUCCEEDED;
}

//+------------------------------------------------------------------+
void OnTimer()
{
   if(TimeLocal() == LastSend) return;
   LastSend = TimeLocal();
   Publish();
}

//+------------------------------------------------------------------+
void OnDeinit(const int reason)
{
   EventKillTimer();
   Print("TWOBERICH MT5 bridge stopped for ", ActiveSymbol, ". No trade actions were performed.");
}
//+------------------------------------------------------------------+
