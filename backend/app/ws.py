from __future__ import annotations

import asyncio
from collections import defaultdict
from typing import Dict, Set

from fastapi import WebSocket


class ConnectionManager:
    """In-memory room-based WebSocket manager for corridors and rides."""

    def __init__(self) -> None:
        self.rooms: Dict[str, Set[WebSocket]] = defaultdict(set)
        self._lock = asyncio.Lock()

    async def connect(self, room: str, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self.rooms[room].add(websocket)

    async def disconnect(self, room: str, websocket: WebSocket) -> None:
        async with self._lock:
            conns = self.rooms.get(room)
            if conns:
                conns.discard(websocket)
                if not conns:
                    self.rooms.pop(room, None)

    async def broadcast(self, room: str, payload: dict) -> None:
        async with self._lock:
            targets = list(self.rooms.get(room, set()))

        dead: list[WebSocket] = []
        for ws in targets:
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)

        if dead:
            async with self._lock:
                conns = self.rooms.get(room)
                if conns:
                    for ws in dead:
                        conns.discard(ws)
                    if not conns:
                        self.rooms.pop(room, None)


ws_manager = ConnectionManager()

