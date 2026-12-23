"""Regression for imported positions, duplicate payouts and all-in trade fees."""
import runpy
import unittest
from decimal import Decimal
from pathlib import Path

AUDIT = runpy.run_path(str(Path(__file__).with_name('audit-prediction-accounting.py')))['audit']

class PredictionAccountingTest(unittest.TestCase):
    def test_imported_positions_have_one_settlement_entitlement(self):
        data = {
            'prediction_markets': [{'id': 'market', 'status': 'resolved', 'outcome': 'yes'}],
            'prediction_fills': [],
            'prediction_positions': [{'market_id': 'market', 'username': 'trader', 'outcome': 'yes', 'quantity': 10}],
            'prediction_position_credits': [{'id': 7, 'market_id': 'market', 'username': 'trader', 'outcome': 'yes', 'quantity': 10}],
            'coin_transactions': [{'username': 'trader', 'reason': 'prediction_market_payout', 'source_key': 'prediction-market-payout:market:trader', 'amount': 10, 'metadata': {'marketId': 'market'}}],
        }
        self.assertEqual(AUDIT(data)['corrections'], [])
        self.assertEqual(AUDIT(data)['positionErrors'], [])
        data['coin_transactions'].append({**data['coin_transactions'][0], 'source_key': 'duplicate'})
        self.assertEqual([row['delta'] for row in AUDIT(data)['corrections']], [Decimal('-10')])

    def test_refunds_include_imported_fees_remaining_cost_and_liquidity_collateral(self):
        data = {
            'prediction_markets': [{'id': 'market', 'status': 'refunded', 'outcome': None}],
            'prediction_fills': [], 'prediction_orders': [],
            'prediction_positions': [],
            'prediction_position_credits': [
                {'id': 1, 'market_id': 'market', 'username': 'trader', 'outcome': 'yes', 'quantity': 20, 'cost_coins': 8.16, 'credited_at': '2026-11-01'},
                {'id': 2, 'market_id': 'market', 'username': 'trader', 'outcome': 'no', 'quantity': 10, 'cost_coins': 3.06, 'credited_at': '2026-11-02'}],
            'prediction_position_nettings': [{'id': 1, 'market_id': 'market', 'username': 'trader', 'quantity': 10, 'created_at': '2026-11-03'}],
            'coin_transactions': [{'username': 'trader', 'reason': 'prediction_trade_credit', 'source_key': 'prediction-position-net:1', 'amount': 10, 'metadata': {'marketId': 'market'}}],
        }
        data['prediction_positions'] = [{'market_id': 'market', 'username': 'trader', 'outcome': 'yes', 'quantity': 10}] + [
            {'market_id': 'market', 'username': 'prediction_admin', 'outcome': side, 'quantity': 50} for side in ('yes','no')]
        liquidity = {'username': 'prediction_admin', 'reason': 'prediction_order_refund', 'source_key': 'prediction-market-refund:market:prediction_admin', 'amount': 50, 'metadata': {'marketId': 'market', 'kind': 'market-refund'}}
        data['coin_transactions'].append(liquidity)
        for refund in (0, 4.08, 5.08):
            with self.subTest(refund=refund):
                data['coin_transactions'] = data['coin_transactions'][:2]
                if refund:
                    data['coin_transactions'].append({'username': 'trader', 'reason': 'prediction_order_refund', 'source_key': 'prediction-market-refund:market:trader', 'amount': refund, 'metadata': {'marketId': 'market', 'kind': 'market-refund'}})
                report = AUDIT(data)
                self.assertEqual(report['positionErrors'], [])
                self.assertEqual(report['openRedemptionErrors'], [])
                self.assertEqual([row['delta'] for row in report['refundErrors']], [] if refund == 4.08 else [Decimal('4.080000')-Decimal(str(refund))])

    def test_raw_and_bundled_fees_must_match_the_executed_trade(self):
        fee_audit = runpy.run_path(str(Path(__file__).with_name('audit-prediction-accounting.py')))['audit_trade_fees']
        fill = {'id': 1, 'market_id': 'market', 'quantity': 10, 'price_cents': 50, 'buyer_username': 'trader',
                'seller_username': None, 'pair_key': 'pair', 'taker_order_id': 7}
        for bundled in (False, True):
            with self.subTest(bundled=bundled):
                receipt = {'username': 'trader', 'reason': 'prediction_order_reserve' if bundled else 'prediction_trade_fee',
                           'amount': -5.2 if bundled else -0.2, 'metadata': {'marketId': 'market', 'orderId': 7}}
                if bundled:
                    receipt['metadata']['fee'] = 0.2
                result = fee_audit({'prediction_fills': [fill], 'coin_transactions': [receipt]})
                self.assertEqual(len(result), 1)
                self.assertEqual(result[0]['expected'], Decimal('0.1'))
                if bundled:
                    receipt['metadata']['fee'] = 0.1
                else:
                    receipt['amount'] = -0.1
                self.assertEqual(fee_audit({'prediction_fills': [fill], 'coin_transactions': [receipt]}), [])

    def test_missing_taker_fee_and_reset_duplicate_fees_are_detected(self):
        fee_audit = runpy.run_path(str(Path(__file__).with_name('audit-prediction-accounting.py')))['audit_trade_fees']
        result = fee_audit({
            'prediction_orders': [{'id': 7, 'market_id': 'market', 'username': 'trader'}],
            'prediction_fills': [{'taker_order_id': 7, 'market_id': 'market', 'quantity': 10,
                                 'price_cents': 50, 'buyer_username': 'trader',
                                 'seller_username': None, 'pair_key': 'pair'}],
            'coin_transactions': [],
        })
        self.assertEqual([(r['expected'], r['actual']) for r in result], [(Decimal('0.1'), Decimal('0'))])
        # A partial prepaid order executed 10 at 50c; the rest was unreserved.
        # Its later market-reset refund returned principal, while fees remained.
        receipts = [
            {'username': 'trader', 'amount': -10.2, 'reason': 'prediction_order_reserve',
             'metadata': {'marketId': 'market', 'orderId': 7, 'fee': 0.2}},
            {'username': 'trader', 'amount': 5, 'reason': 'prediction_order_refund',
             'metadata': {'marketId': 'market', 'orderId': 7}},
            {'username': 'trader', 'amount': 5, 'reason': 'prediction_order_refund',
             'metadata': {'marketId': 'market', 'kind': 'filled-bets-reset'}},
        ]
        data = {'prediction_fills': [], 'coin_transactions': receipts}
        self.assertEqual(fee_audit(data)[0]['expected'], Decimal('0.1'))
        receipts[0]['amount'] = -10.1
        receipts[0]['metadata']['fee'] = 0.1
        self.assertEqual(fee_audit(data), [])

    def test_new_fee_schedule_is_audited_without_repricing_old_orders(self):
        fee_audit = runpy.run_path(str(Path(__file__).with_name('audit-prediction-accounting.py')))['audit_trade_fees']
        fills = [{'taker_order_id': order, 'market_id': 'market', 'quantity': 100,
                  'price_cents': 99, 'buyer_username': 'trader', 'seller_username': None,
                  'pair_key': 'pair'} for order in (7, 8)]
        receipts = [
            {'username': 'trader', 'amount': -100.98, 'reason': 'prediction_order_reserve',
             'metadata': {'marketId': 'market', 'orderId': 7, 'fee': 1.98}},
            {'username': 'trader', 'amount': -99.18, 'reason': 'prediction_order_reserve',
             'metadata': {'marketId': 'market', 'orderId': 8, 'fee': 0.18,
                          'priceCents': 99, 'quantity': 100, 'feeSchedule': 'tapered-v1'}},
        ]
        self.assertEqual(fee_audit({'prediction_fills': fills, 'coin_transactions': receipts}), [])
        self.assertEqual(fee_audit({'prediction_fills': [], 'coin_transactions': receipts}), [])
        receipts[1]['metadata']['fee'] = 1.98
        self.assertEqual(fee_audit({'prediction_fills': fills, 'coin_transactions': receipts})[0]['expected'], Decimal('0.18'))

if __name__ == '__main__':
    unittest.main()
