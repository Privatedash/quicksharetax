import type {
  CompleteRideResponse,
  Gender,
  GenderPreference,
  Hub,
  Message,
  Ride,
  RideDetail,
  TimeWindow,
  UserMe,
  VehicleType,
} from "./types";

const API_BASE = "/backend-api";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data?.detail === "string") {
        detail = data.detail;
      } else if (Array.isArray(data?.detail) && data.detail[0]?.msg) {
        detail = data.detail[0].msg;
      }
    } catch {
      // ignore json parse failure
    }
    throw new ApiError(detail, res.status);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => request<{ status: string; dev_login: boolean }>("/health"),

  getHubs: () => request<Hub[]>("/hubs"),

  // Auth
  getMe: () => request<UserMe>("/auth/me"),
  getWsToken: () => request<{ ws_token: string }>("/auth/ws-token"),
  googleExchange: (id_token: string) =>
    request<{ user: UserMe; ws_token: string }>("/auth/google", {
      method: "POST",
      body: JSON.stringify({ id_token }),
    }),
  devLogin: (payload: {
    email: string;
    name: string;
    gender?: Gender;
    phone_whatsapp?: string;
    workplace_hub_id?: number | null;
    work_email_verified?: boolean;
  }) =>
    request<{ user: UserMe; ws_token: string }>("/auth/dev-login", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  logout: () => request<{ ok: boolean }>("/auth/logout", { method: "POST" }),
  updateProfile: (payload: {
    name?: string;
    gender?: Gender;
    phone_whatsapp?: string;
    workplace_hub_id?: number | null;
    work_email_verified?: boolean;
  }) =>
    request<UserMe>("/auth/me", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  // Rides
  listRides: (params?: {
    origin_hub_id?: number;
    destination_hub_id?: number;
    time_window?: TimeWindow;
    mine?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.origin_hub_id)
      qs.set("origin_hub_id", String(params.origin_hub_id));
    if (params?.destination_hub_id)
      qs.set("destination_hub_id", String(params.destination_hub_id));
    if (params?.time_window) qs.set("time_window", params.time_window);
    if (params?.mine) qs.set("mine", "true");
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<Ride[]>(`/rides${suffix}`);
  },

  getRide: (id: number) => request<RideDetail>(`/rides/${id}`),

  createRide: (payload: {
    origin_hub_id: number;
    destination_hub_id: number;
    departure_time: string;
    train_or_bus_note?: string;
    vehicle_type: VehicleType;
    estimated_total_fare: number;
    gender_preference: GenderPreference;
    phone_whatsapp?: string;
  }) =>
    request<RideDetail>("/rides", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  requestSeat: (rideId: number) =>
    request<RideDetail>(`/rides/${rideId}/request`, { method: "POST" }),

  respondParticipant: (
    rideId: number,
    userId: number,
    action: "APPROVE" | "DECLINE"
  ) =>
    request<RideDetail>(`/rides/${rideId}/participants/${userId}/respond`, {
      method: "POST",
      body: JSON.stringify({ action }),
    }),

  checkIn: (rideId: number) =>
    request<RideDetail>(`/rides/${rideId}/checkin`, { method: "POST" }),

  markNoShow: (rideId: number, userId: number) =>
    request<RideDetail>(`/rides/${rideId}/participants/${userId}/no-show`, {
      method: "POST",
    }),

  bookRide: (
    rideId: number,
    payload?: { vehicle_number?: string; pickup_spot_note?: string }
  ) =>
    request<RideDetail>(`/rides/${rideId}/book`, {
      method: "POST",
      body: JSON.stringify(payload || {}),
    }),

  updateBookingDetails: (
    rideId: number,
    payload: { vehicle_number: string; pickup_spot_note: string }
  ) =>
    request<RideDetail>(`/rides/${rideId}/booking-details`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  completeRide: (rideId: number) =>
    request<CompleteRideResponse>(`/rides/${rideId}/complete`, {
      method: "POST",
    }),

  cancelRide: (rideId: number) =>
    request<RideDetail>(`/rides/${rideId}/cancel`, { method: "POST" }),

  // Chat
  getCorridorMessages: (originHubId: number, destinationHubId: number) =>
    request<Message[]>(
      `/messages/corridor/${originHubId}/${destinationHubId}`
    ),

  postCorridorMessage: (
    originHubId: number,
    destinationHubId: number,
    content: string
  ) =>
    request<Message>(
      `/messages/corridor/${originHubId}/${destinationHubId}`,
      {
        method: "POST",
        body: JSON.stringify({ content }),
      }
    ),

  getRideMessages: (rideId: number) =>
    request<Message[]>(`/messages/ride/${rideId}`),

  postRideMessage: (rideId: number, content: string) =>
    request<Message>(`/messages/ride/${rideId}`, {
      method: "POST",
      body: JSON.stringify({ content }),
    }),
};

