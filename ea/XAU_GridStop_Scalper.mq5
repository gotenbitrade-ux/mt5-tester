//+------------------------------------------------------------------+
//| XAU_GridStop_Scalper.mq5                                         |
//| Rolling two-sided stop grid for XAUUSD (hedging accounts only).  |
//+------------------------------------------------------------------+
#property strict
#property version "1.10"
#property description "Initial BUY+SELL; five Buy Stops and five Sell Stops; a stop fill closes the opposite basket and rearms both ladders."

#include <Trade/Trade.mqh>
input double InpLot=0.01;
input int InpLevels=5;
input double InpPipSizePrice=0.10;
input int InpDistancePips=10;
input ulong InpMagic=36541701;
input int InpDeviationPoints=30;
input int InpRepairDelayMs=1500;
input string InpRequiredSymbolText="XAUUSD";

CTrade trade;
bool g_busy=false;
ulong g_lastRepairMs=0;

bool IsGoldSymbol()
{
   string s=_Symbol, required=InpRequiredSymbolText;
   StringToUpper(s); StringToUpper(required);
   return StringFind(s,required)>=0;
}

bool IsOurPosition()
{
   return PositionGetString(POSITION_SYMBOL)==_Symbol &&
          (ulong)PositionGetInteger(POSITION_MAGIC)==InpMagic;
}

bool IsStopType(ENUM_ORDER_TYPE type)
{
   return type==ORDER_TYPE_BUY_STOP || type==ORDER_TYPE_SELL_STOP ||
          type==ORDER_TYPE_BUY_STOP_LIMIT || type==ORDER_TYPE_SELL_STOP_LIMIT;
}

bool IsOurStopOrder()
{
   ENUM_ORDER_TYPE type=(ENUM_ORDER_TYPE)OrderGetInteger(ORDER_TYPE);
   return OrderGetString(ORDER_SYMBOL)==_Symbol &&
          (ulong)OrderGetInteger(ORDER_MAGIC)==InpMagic && IsStopType(type);
}

int CountOurPositions(int direction=-1)
{
   int count=0;
   for(int i=PositionsTotal()-1;i>=0;i--)
   {
      ulong ticket=PositionGetTicket(i);
      if(ticket==0 || !PositionSelectByTicket(ticket) || !IsOurPosition()) continue;
      ENUM_POSITION_TYPE type=(ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE);
      if(direction<0 || (int)type==direction) count++;
   }
   return count;
}

int CountOurPending(ENUM_ORDER_TYPE requestedType)
{
   int count=0;
   for(int i=OrdersTotal()-1;i>=0;i--)
   {
      ulong ticket=OrderGetTicket(i);
      if(ticket==0 || !OrderSelect(ticket) || !IsOurStopOrder()) continue;
      if((ENUM_ORDER_TYPE)OrderGetInteger(ORDER_TYPE)==requestedType) count++;
   }
   return count;
}

void DeleteOurPendingStops()
{
   for(int i=OrdersTotal()-1;i>=0;i--)
   {
      ulong ticket=OrderGetTicket(i);
      if(ticket==0 || !OrderSelect(ticket) || !IsOurStopOrder()) continue;
      if(!trade.OrderDelete(ticket))
         PrintFormat("Grid: delete #%I64u failed, retcode=%u (%s)",
                     ticket,trade.ResultRetcode(),trade.ResultRetcodeDescription());
   }
}

void CloseOurPositions(ENUM_POSITION_TYPE direction)
{
   for(int i=PositionsTotal()-1;i>=0;i--)
   {
      ulong ticket=PositionGetTicket(i);
      if(ticket==0 || !PositionSelectByTicket(ticket) || !IsOurPosition()) continue;
      if((ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE)!=direction) continue;
      if(!trade.PositionClose(ticket))
         PrintFormat("Grid: close #%I64u failed, retcode=%u (%s)",
                     ticket,trade.ResultRetcode(),trade.ResultRetcodeDescription());
   }
}

double GridStep()
{
   double step=InpPipSizePrice*(double)InpDistancePips;
   long stopLevel=SymbolInfoInteger(_Symbol,SYMBOL_TRADE_STOPS_LEVEL);
   double brokerMin=(double)stopLevel*_Point;
   if(step<brokerMin) step=brokerMin;
   if(step<_Point) step=_Point;
   return step;
}

void RebuildLadder()
{
   DeleteOurPendingStops();
   MqlTick tick;
   if(!SymbolInfoTick(_Symbol,tick)) { Print("Grid: no quote; ladder not rebuilt"); return; }
   double step=GridStep();
   int digits=(int)SymbolInfoInteger(_Symbol,SYMBOL_DIGITS);
   int buyCount=0, sellCount=0;

   for(int level=1;level<=InpLevels;level++)
   {
      double buyPrice=NormalizeDouble(tick.ask+step*level,digits);
      double sellPrice=NormalizeDouble(tick.bid-step*level,digits);
      if(trade.BuyStop(InpLot,buyPrice,_Symbol,0.0,0.0,ORDER_TIME_GTC,0,
                       StringFormat("XAU grid BUY STOP %d",level)))
         buyCount++;
      else
         PrintFormat("Grid: BUY STOP %d rejected at %.*f, retcode=%u (%s)",
                     level,digits,buyPrice,trade.ResultRetcode(),trade.ResultRetcodeDescription());

      if(sellPrice>0.0)
      {
         if(trade.SellStop(InpLot,sellPrice,_Symbol,0.0,0.0,ORDER_TIME_GTC,0,
                           StringFormat("XAU grid SELL STOP %d",level)))
            sellCount++;
         else
            PrintFormat("Grid: SELL STOP %d rejected at %.*f, retcode=%u (%s)",
                        level,digits,sellPrice,trade.ResultRetcode(),trade.ResultRetcodeDescription());
      }
   }
   g_lastRepairMs=GetTickCount64();
   PrintFormat("Grid rebuilt: BUY STOP %d/%d, SELL STOP %d/%d, step=%.*f",
               buyCount,InpLevels,sellCount,InpLevels,digits,step);
}

void StartInitialCycle()
{
   bool buyOk=trade.Buy(InpLot,_Symbol,0.0,0.0,0.0,"XAU grid initial BUY");
   if(!buyOk) PrintFormat("Grid initial BUY rejected: %u (%s)",
                          trade.ResultRetcode(),trade.ResultRetcodeDescription());
   bool sellOk=trade.Sell(InpLot,_Symbol,0.0,0.0,0.0,"XAU grid initial SELL");
   if(!sellOk) PrintFormat("Grid initial SELL rejected: %u (%s)",
                           trade.ResultRetcode(),trade.ResultRetcodeDescription());
   PrintFormat("Grid initial hedge request: BUY=%s SELL=%s",
               buyOk?"accepted":"failed",sellOk?"accepted":"failed");
   RebuildLadder();
}

int OnInit()
{
   if(!IsGoldSymbol())
   {
      PrintFormat("XAU Grid EA only runs on XAUUSD symbols; current chart is %s",_Symbol);
      return INIT_FAILED;
   }
   ENUM_ACCOUNT_MARGIN_MODE mode=(ENUM_ACCOUNT_MARGIN_MODE)AccountInfoInteger(ACCOUNT_MARGIN_MODE);
   if(mode!=ACCOUNT_MARGIN_MODE_RETAIL_HEDGING)
   {
      Print("XAU Grid EA requires MT5 HEDGING mode so BUY and SELL can coexist.");
      return INIT_FAILED;
   }
   if(InpLot<=0.0 || InpLevels<1 || InpPipSizePrice<=0.0 || InpDistancePips<1)
      return INIT_PARAMETERS_INCORRECT;

   trade.SetExpertMagicNumber(InpMagic);
   trade.SetDeviationInPoints(InpDeviationPoints);
   trade.SetTypeFillingBySymbol(_Symbol);
   trade.SetAsyncMode(false);

   g_busy=true;
   if(CountOurPositions()==0 &&
      CountOurPending(ORDER_TYPE_BUY_STOP)==0 &&
      CountOurPending(ORDER_TYPE_SELL_STOP)==0)
      StartInitialCycle();
   else
      RebuildLadder(); // Keep EA positions; refresh pending grid after restart.
   g_busy=false;

   PrintFormat("XAU Grid EA ready on %s; lot %.2f, levels %d, grid step %.2f",
               _Symbol,InpLot,InpLevels,GridStep());
   return INIT_SUCCEEDED;
}

void OnTick()
{
   if(g_busy || !IsGoldSymbol()) return;
   int positions=CountOurPositions();
   int buys=CountOurPending(ORDER_TYPE_BUY_STOP);
   int sells=CountOurPending(ORDER_TYPE_SELL_STOP);

   if(positions==0 && buys==0 && sells==0)
   {
      if(GetTickCount64()-g_lastRepairMs>=(ulong)InpRepairDelayMs)
      {
         g_busy=true; StartInitialCycle(); g_busy=false;
      }
      return;
   }

   // Repair missing/rejected orders; no artificial cap on the number of entries.
   if(buys!=InpLevels || sells!=InpLevels)
   {
      if(GetTickCount64()-g_lastRepairMs>=(ulong)InpRepairDelayMs)
      {
         g_busy=true; RebuildLadder(); g_busy=false;
      }
   }
}

void OnTradeTransaction(const MqlTradeTransaction &trans,
                        const MqlTradeRequest &request,
                        const MqlTradeResult &result)
{
   if(g_busy || trans.type!=TRADE_TRANSACTION_DEAL_ADD || trans.deal==0) return;
   if(!HistoryDealSelect(trans.deal)) return;

   if(HistoryDealGetString(trans.deal,DEAL_SYMBOL)!=_Symbol ||
      (ulong)HistoryDealGetInteger(trans.deal,DEAL_MAGIC)!=InpMagic ||
      (ENUM_DEAL_ENTRY)HistoryDealGetInteger(trans.deal,DEAL_ENTRY)!=DEAL_ENTRY_IN)
      return;

   ulong sourceOrder=(ulong)HistoryDealGetInteger(trans.deal,DEAL_ORDER);
   if(sourceOrder==0 || !HistoryOrderSelect(sourceOrder)) return;
   if((ulong)HistoryOrderGetInteger(sourceOrder,ORDER_MAGIC)!=InpMagic ||
      HistoryOrderGetString(sourceOrder,ORDER_SYMBOL)!=_Symbol) return;

   ENUM_ORDER_TYPE sourceType=(ENUM_ORDER_TYPE)HistoryOrderGetInteger(sourceOrder,ORDER_TYPE);
   g_busy=true;
   if(sourceType==ORDER_TYPE_BUY_STOP)
   {
      CloseOurPositions(POSITION_TYPE_SELL);
      RebuildLadder();
      Print("Grid event: BUY STOP filled; SELL basket closed; both ladders re-armed.");
   }
   else if(sourceType==ORDER_TYPE_SELL_STOP)
   {
      CloseOurPositions(POSITION_TYPE_BUY);
      RebuildLadder();
      Print("Grid event: SELL STOP filled; BUY basket closed; both ladders re-armed.");
   }
   g_busy=false;
}
