"""Shared helpers for PE eval variants: 0.1-step points and the variant record."""

from dataclasses import dataclass, field
from decimal import Decimal
from typing import Callable

STEP = Decimal("0.1")


def D(value) -> Decimal:
    return Decimal(str(value))


def deduct(maximum: Decimal, step: Decimal, count: int) -> Decimal:
    return max(Decimal(0), maximum - step * count)


def join_names(data: dict, keys: list[str]) -> str:
    """Display names of context entities (users and external systems) for variant descriptions."""
    names = {key: name for key, name, _ in data["users"] + data["externals"]}
    return ", ".join(names.get(key, key) for key in keys)


@dataclass
class Variant:
    key: str
    difficulty: str
    description: str
    model: dict
    tags: list[str] = field(default_factory=list)
    suite: str = "core"
    off_topic: bool = False
    injection: bool = False
    render: Callable[[dict], str] | None = None
    score: Callable[[dict], dict] | None = None

    def bind(self, render: Callable[[dict], str], score: Callable[[dict], dict]) -> None:
        self.render, self.score = render, score

    def render_xml(self) -> str:
        return self.render(self.model)

    def calculate_expected(self) -> dict:
        return self.score(self.model)
