//+------------------------------------------------------------------+
//| TWOBERICH_MT4_Bridge.mq4                                          |
//| Publishes real MT4 candles and indicator buffers to TWOBERICH.   |
//| DATA ONLY: this Expert Advisor never sends trading orders.       |
//+------------------------------------------------------------------+
#property strict
#property version   "1.00"
#property description "Publishes MT4 candles and indicator buffers to TWOBERICH. No trading."

input string BridgeURL = "https://twoberich-mt5-bridge.onrender.com";
input string IngestToken = "PASTE_YOUR_TWOBERICH_MT4_TOKEN_HERE";
input string PublishSymbol = "";        // Blank = the chart symbol
input int    BarsToSend = 400;           // Initial history per timeframe
input int    PublishIntervalSeconds = 3;
input int    BuiltinPeriod = 14;         // Period for built-in MA/RSI/ATR/CCI/ADX
input int    MacdFast = 12;
input int    MacdSlow = 26;
input int    MacdSignal = 9;

// Up to five indicator plots. Custom indicators must be compiled and installed
// in MQL4/Indicators. Use the indicator file name without .mq4 or .ex4.
// Custom iCustom calls use the indicator's default input values.
input string Indicator1Name = "";
input int    Indicator1Buffer = 0;
input string Indicator2Name = "";
input int    Indicator2Buffer = 0;
input string Indicator3Name = "";
input int    Indicator3Buffer = 0;
input string Indicator4Name = "";
input int    Indicator4Buffer = 0;
input string Indicator5Name = "";
input int    Indicator5Buffer = 0;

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
string JsonEscape(string value)
{
   StringReplace(value, "\\", "\\\\");
   StringReplace(value, "\"", "\\\"");
   StringReplace(value, "\r", "");
   StringReplace(value, "\n", " ");
   return value;
}

//+------------------------------------------------------------------+
string SlotName(int slot)
{
   if(slot == 0) return Indicator1Name;
   if(slot == 1) return Indicator2Name;
   if(slot == 2) return Indicator3Name;
   if(slot == 3) return Indicator4Name;
   if(slot == 4) return Indicator5Name;
   return "";
}

//+------------------------------------------------------------------+
int SlotBuffer(int slot)
{
   if(slot == 0) return Indicator1Buffer;
   if(slot == 1) return Indicator2Buffer;
   if(slot == 2) return Indicator3Buffer;
   if(slot == 3) return Indicator4Buffer;
   if(slot == 4) return Indicator5Buffer;
   return 0;
}

//+------------------------------------------------------------------+
//| Built-in shortcuts: SMA, EMA, RSI, ATR, CCI, ADX, MACD,           |
//| BOLLINGER and STOCHASTIC. Custom names are read with iCustom.     |
//+------------------------------------------------------------------+
double ReadIndicatorValue(string name, int buffer, ENUM_TIMEFRAMES tf, int shift)
{
   string key = name;
   StringToUpper(key);
   int period = MathMax(2, BuiltinPeriod);

   if(key == "SMA" || key == "MA" || key == "MOVINGAVERAGE")
      return iMA(ActiveSymbol, tf, period, 0, MODE_SMA, PRICE_CLOSE, shift);

   if(key == "EMA")
      return iMA(ActiveSymbol, tf, period, 0, MODE_EMA, PRICE_CLOSE, shift);

   if(key == "SMMA")
      return iMA(ActiveSymbol, tf, period, 0, MODE_SMMA, PRICE_CLOSE, shift);

   if(key == "LWMA")
      return iMA(ActiveSymbol, tf, period, 0, MODE_LWMA, PRICE_CLOSE, shift);

   if(key == "RSI")
      return iRSI(ActiveSymbol, tf, period, PRICE_CLOSE, shift);

   if(key == "ATR")
      return iATR(ActiveSymbol, tf, period, shift);

   if(key == "CCI")
      return iCCI(ActiveSymbol, tf, period, PRICE_TYPICAL, shift);

   if(key == "ADX")
   {
      int mode = MODE_MAIN;
      if(buffer == 1) mode = MODE_PLUSDI;
      if(buffer == 2) mode = MODE_MINUSDI;
      return iADX(ActiveSymbol, tf, period, PRICE_CLOSE, mode, shift);
   }

   if(key == "MACD")
   {
      int mode = (buffer == 1 ? MODE_SIGNAL : MODE_MAIN);
      return iMACD(ActiveSymbol, tf, MacdFast, MacdSlow, MacdSignal,
                   PRICE_CLOSE, mode, shift);
   }

   if(key == "BOLLINGER" || key == "BOLLINGERBANDS" || key == "BB")
   {
      int mode = MODE_UPPER;
      if(buffer == 1) mode = MODE_MAIN;
      if(buffer == 2) mode = MODE_LOWER;
      return iBands(ActiveSymbol, tf, period, 2.0, 0, PRICE_CLOSE, mode, shift);
   }

   if(key == "STOCHASTIC" || key == "STOCH")
   {
      int mode = (buffer == 1 ? MODE_SIGNAL : MODE_MAIN);
      return iStochastic(ActiveSymbol, tf, 5, 3, 3, MODE_SMA,
                         STO_LOWHIGH, mode, shift);
   }

   // Custom indicator: omit optional inputs so MT4 uses the indicator's defaults.
   // The requested buffer is the SetIndexBuffer() line index (0 to 7).
   ResetLastError();
   return iCustom(ActiveSymbol, tf, name, MathMax(0, MathMin(7, buffer)), shift);
}

//+------------------------------------------------------------------+
string NumberOrNull(double value, int digits)
{
   if(value == EMPTY_VALUE || value != value || value > 1.0e+100 || value < -1.0e+100)
      return "null";
   return DoubleToString(value, digits);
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
   {
      Print("TWOBERICH MT4: no history for ", ActiveSymbol, " ", TfName(tf),
            ". CopyRates error ", GetLastError());
      return "";
   }

   MqlTick tick;
   ZeroMemory(tick);
   SymbolInfoTick(ActiveSymbol, tick);
   int digits = (int)MarketInfo(ActiveSymbol, MODE_DIGITS);
   double point = MarketInfo(ActiveSymbol, MODE_POINT);

   string json = "{";
   json += "\"full\":" + (full ? "true" : "false");
   json += ",\"digits\":" + IntegerToString(digits);
   json += ",\"point\":" + DoubleToString(point, digits);
   json += ",\"bid\":" + DoubleToString(tick.bid, digits);
   json += ",\"ask\":" + DoubleToString(tick.ask, digits);
   json += ",\"last\":" + DoubleToString(tick.bid, digits);
   json += ",\"bars\":[";

   int emitted = 0;
   // ArraySetAsSeries=true: index 0 is the current bar. Descending index
   // order sends the older candles first, which the cloud receiver sorts.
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

   json += "],\"indicators\":[";
   int indicatorCount = 0;
   for(int slot = 0; slot < 5; slot++)
   {
      string indicatorName = SlotName(slot);
      if(StringLen(indicatorName) == 0) continue;
      int buffer = MathMax(0, MathMin(7, SlotBuffer(slot)));

      if(indicatorCount > 0) json += ",";
      json += "{\"name\":\"" + JsonEscape(indicatorName) + "\"";
      json += ",\"buffer\":" + IntegerToString(buffer);
      json += ",\"values\":[";

      int valuesEmitted = 0;
      for(int j = copied - 1; j >= 0; j--)
      {
         double value = ReadIndicatorValue(indicatorName, buffer, tf, j);
         if(valuesEmitted > 0) json += ",";
         json += "{\"time\":" + IntegerToString((long)rates[j].time);
         json += ",\"value\":" + NumberOrNull(value, 8) + "}";
         valuesEmitted++;
      }
      json += "]}";
      indicatorCount++;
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
      Print("TWOBERICH MT4: no candle frames available for ", ActiveSymbol);
      return false;
   }

   string body = "{\"symbol\":\"" + JsonEscape(ActiveSymbol) +
                 "\",\"timeframes\":{" + framesJson + "}}";
   char data[];
   int bytes = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(bytes <= 1)
   {
      Print("TWOBERICH MT4: could not encode request body.");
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
   url += "/api/mt4/ingest";

   ResetLastError();
   int status = WebRequest("POST", url, headers, 10000, data, result, resultHeaders);
   if(status == -1)
   {
      Print("TWOBERICH MT4: WebRequest failed. Error ", GetLastError(),
            ". Add ", BridgeURL, " under MT4 Tools > Options > Expert Advisors > Allow WebRequest.");
      return false;
   }

   string response = CharArrayToString(result, 0, -1, CP_UTF8);
   if(status >= 200 && status < 300)
   {
      if(StringFind(response, "\"need_full_history\":true") >= 0)
      {
         InitialHistorySent = false;
         Print("TWOBERICH MT4: bridge cache is empty; resending full history next cycle.");
      }
      else
      {
         InitialHistorySent = true;
      }
      Print("TWOBERICH MT4: published ", ActiveSymbol, " candles and indicator buffers. HTTP ", status, ".");
      return true;
   }

   Print("TWOBERICH MT4: HTTP ", status, ". Response: ", response);
   return false;
}

//+------------------------------------------------------------------+
int OnInit()
{
   ActiveSymbol = (StringLen(PublishSymbol) > 0 ? PublishSymbol : Symbol());
   if(!SymbolSelect(ActiveSymbol, true))
   {
      Print("TWOBERICH MT4: unable to select ", ActiveSymbol,
            ". Confirm the exact broker symbol in Market Watch.");
      return INIT_FAILED;
   }

   if(StringFind(IngestToken, "PASTE_YOUR_") == 0 || StringLen(IngestToken) < 20)
   {
      Print("TWOBERICH MT4: set the private IngestToken input before starting.");
      return INIT_PARAMETERS_INCORRECT;
   }

   int configured = 0;
   for(int i = 0; i < 5; i++)
      if(StringLen(SlotName(i)) > 0) configured++;

   EventSetTimer(MathMax(1, MathMin(PublishIntervalSeconds, 30)));
   Print("TWOBERICH MT4 bridge ready for ", ActiveSymbol, ". Indicator slots configured: ",
         configured, ". Publishing M1/M5/M15/H1/H4. No trades will be placed.");
   Print("Allow WebRequest for ", BridgeURL);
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
   Print("TWOBERICH MT4 bridge stopped for ", ActiveSymbol, ". No trade actions were performed.");
}
//+------------------------------------------------------------------+
