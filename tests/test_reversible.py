import numpy as np
from hypothesis import given, settings
from hypothesis import strategies as st

from chronos_reverse import feistel, second_order
from chronos_reverse.bits import pack, unpack
from chronos_reverse.rng import rng


@given(
    n=st.integers(3, 260),
    rule=st.integers(0, 255),
    steps=st.integers(0, 40),
    seed=st.integers(0, 2**31),
)
@settings(max_examples=150, deadline=None)
def test_second_order_forward_then_backward_is_identity(n: int, rule: int, steps: int, seed: int) -> None:
    pair = rng(seed).integers(0, 2, size=(2, n), dtype=np.uint8)
    p = pack(pair)
    a, b = second_order.run(p[0], p[1], n, rule, 1, steps)
    a, b = second_order.run(a, b, n, rule, 1, -steps)
    assert np.array_equal(unpack(np.stack([a, b]), n), pair)


@given(n=st.integers(5, 200), rule=st.integers(0, 2**32 - 1), seed=st.integers(0, 2**31))
@settings(max_examples=60, deadline=None)
def test_second_order_radius2_reversible(n: int, rule: int, seed: int) -> None:
    pair = pack(rng(seed).integers(0, 2, size=(2, n), dtype=np.uint8))
    a, b = second_order.run(pair[0], pair[1], n, rule, 2, 17)
    a, b = second_order.run(a, b, n, rule, 2, -17)
    assert np.array_equal(a, pair[0]) and np.array_equal(b, pair[1])


@given(
    h=st.integers(3, 130),
    schedule=st.lists(st.integers(0, 255), min_size=1, max_size=4),
    rounds=st.integers(0, 40),
    start=st.integers(0, 9),
    seed=st.integers(0, 2**31),
)
@settings(max_examples=150, deadline=None)
def test_feistel_forward_then_backward_is_identity(
    h: int, schedule: list[int], rounds: int, start: int, seed: int
) -> None:
    row = rng(seed).integers(0, 2, size=2 * h, dtype=np.uint8)
    fwd = feistel.run(row, schedule, 1, rounds, start_round=start)
    back = feistel.run(fwd, schedule, 1, -rounds, start_round=start + rounds)
    assert np.array_equal(back, row)


def test_trajectories_agree_with_run() -> None:
    n = 96
    seed = rng(5).integers(0, 2, size=(2, n), dtype=np.uint8)
    traj = second_order.trajectory(seed, 110, 1, 50)
    assert traj.shape == (52, n)
    p = pack(seed)
    a, b = second_order.run(p[0], p[1], n, 110, 1, 50)
    assert np.array_equal(unpack(np.stack([a, b]), n), traj[-2:])
    ft = feistel.trajectory(seed[0], [30, 90], 1, 21)
    assert np.array_equal(ft[-1], feistel.run(seed[0], [30, 90], 1, 21))
    assert np.array_equal(ft[1][:48], ft[0][48:])  # L' = R
