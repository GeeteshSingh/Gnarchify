import threading
import unittest

from livelens.bounded_queue import BoundedQueue


class BoundedQueueTest(unittest.TestCase):
    def test_drop_policy_counts_refusals(self):
        queue = BoundedQueue(10, "drop")
        for i in range(25):
            queue.put(i)
        stats = queue.stats()
        self.assertEqual(stats["accepted"], 10)
        self.assertEqual(stats["dropped"], 15)
        self.assertEqual(stats["accepted"] + stats["dropped"], 25)

    def test_block_policy_waits_for_room(self):
        queue = BoundedQueue(5, "block")
        seen = []
        thread = threading.Thread(target=lambda: [seen.append(queue.get()) for _ in range(20)])
        thread.start()
        for i in range(20):
            self.assertTrue(queue.put(i))
        thread.join(timeout=5)
        stats = queue.stats()
        self.assertEqual(stats["accepted"], 20)
        self.assertEqual(stats["dropped"], 0)
        self.assertEqual(sorted(seen), list(range(20)))


if __name__ == "__main__":
    unittest.main()
