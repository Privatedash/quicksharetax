from __future__ import annotations

import asyncio
from collections import defaultdict
from typing import Dict, Optional, Tuple

from fastapi import WebSocket


class ConnectionManager:
    """In-memory room-based WebSocket manager for corridors and rides."""

    def __init__(self) -> None:
        # room -> {websocket: user_id}
        self.rooms: Dict[str, Dict[WebSocket, int]] = defaultdict(dict)
        self._lock = asyncio.Lock()

    async def join(self, room: str, websocket: WebSocket, user_id: int) -> None:
        async with self._lock:
            self.rooms[room][websocket] = user_id

    async def disconnect(self, room: str, websocket: WebSocket) -> None:
        async with self._lock:
            conns = self.rooms.get(room)
            if conns:
                conns.pop(websocket, None)
                if not conns:
                    self.rooms.pop(room, None)

    async def evict_user(self, room: str, user_id: int, code: int = 1008) -> None:
        async with self._lock:
            conns = self.rooms.get(room, {})
            to_remove = [ws for ws, uid in conns.items() if uid == user_id]
            for ws in to_remove:
                conns.pop(ws, None)
            if not conns and room in self.rooms:
                self.rooms.pop(room, None)

        for ws in to_remove:
            try:
                await ws.close(code=code)
            except Exception:
                pass

    async def close_room(self, room: str, code: int = 1000) -> None:
        async with self._lock:
            conns = list(self.rooms.pop(room, {}).keys())
        for ws in conns:
            try:
                await ws.close(code=code)
            except Exception:
                pass

    async def broadcast(self, room: str, payload: dict) -> None:
        async with self._lock:
            targets: list[Tuple[WebSocket, int]] = list(self.rooms.get(room, {}).items())

        dead: list[WebSocket] = []
        for ws, _uid in targets:
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)

        if dead:
            async with self._lock:
                conns = self.rooms.get(room)
                if conns:
                    for ws in dead:
                        conns.pop(ws, None)
                    if not conns:
                        self.rooms.pop(room, None)


ws_manager = ConnectionManager()
