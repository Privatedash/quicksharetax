export type Gender = "MALE" | "FEMALE" | "OTHER" | "UNSPECIFIED";
export type HubCategory = "TRANSIT" | "WORKPLACE";
export type VehicleType = "AUTO_3" | "CAB_4";
export type GenderPreference = "ANY" | "WOMEN_ONLY";
export type RideStatus =
  | "OPEN"
  | "READY_TO_BOOK"
  | "BOOKED"
  | "COMPLETED"
  | "CANCELLED";
export type ParticipantRole = "OWNER" | "RIDER";
export type ParticipantStatus =
  | "REQUESTED"
  | "APPROVED"
  | "DECLINED"
  | "CHECKED_IN"
  | "NO_SHOW";

export interface Hub {
  id: number;
  name: string;
  category: HubCategory;
  landmark_note: string;
  is_active: boolean;
}

export interface UserPublic {
  id: number;
  name: string;
  work_email_verified: boolean;
  completed_rides: number;
}

export interface UserMe extends UserPublic {
  email: string;
  avatar_url: string | null;
  gender: Gender;
  phone_whatsapp: string | null;
  workplace_hub_id: number | null;
  workplace_hub: Hub | null;
  no_show_count: number;
  created_at: string;
}

export interface Ride {
  id: number;
  creator_id: number;
  origin_hub_id: number;
  destination_hub_id: number;
  departure_time: string;
  train_or_bus_note: string | null;
  vehicle_type: VehicleType;
  total_seats: number;
  estimated_total_fare: number;
  gender_preference: GenderPreference;
  status: RideStatus;
  vehicle_number: string | null;
  pickup_spot_note: string | null;
  created_at: string;
  origin_hub: Hub;
  destination_hub: Hub;
  creator: UserPublic;
  seats_filled: number;
  checked_in_count: number;
  per_person_fare: number;
  my_status: ParticipantStatus | null;
  my_role: ParticipantRole | null;
}

export interface Participant {
  id: number;
  ride_id: number;
  user_id: number;
  role: ParticipantRole;
  status: ParticipantStatus;
  updated_at: string;
  user: UserPublic;
  phone_shared: boolean;
  shared_phone: string | null;
}

export interface RideDetail extends Ride {
  participants: Participant[];
  chat_unlocked: boolean;
}

export interface CompleteRideResponse {
  ride: RideDetail;
  final_per_person_fare: number;
  checked_in_participants: number;
}

export interface Message {
  id: number;
  channel_type: "CORRIDOR" | "RIDE";
  corridor_key: string | null;
  ride_id: number | null;
  sender_id: number;
  content: string;
  created_at: string;
  sender: UserPublic;
}

export type TimeWindow = "next_2h" | "morning_rush" | "evening_rush" | "all";
