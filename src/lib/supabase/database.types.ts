
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "addresses": {
                  Row: {
                    "address_line": string,"city": string,"created_at": string,"customer_id": string,"id": string,"instructions": string | null,"last_used_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line": string,"city": string,"created_at"?: string,"customer_id": string,"id"?: string,"instructions"?: string | null,"last_used_at"?: string
                  }
                  Update: {
                    "address_line"?: string,"city"?: string,"created_at"?: string,"customer_id"?: string,"id"?: string,"instructions"?: string | null,"last_used_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "addresses_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    }
                  ]
                },"admin_permissions": {
                  Row: {
                    "audience": string,"description": string,"key": string
                  }
                  ComputedFields: never
                  Insert: {
                    "audience"?: string,"description": string,"key": string
                  }
                  Update: {
                    "audience"?: string,"description"?: string,"key"?: string
                  }
                  Relationships: [
                    
                  ]
                },"admin_roles": {
                  Row: {
                    "audience": string,"created_at": string,"description": string | null,"id": number,"is_builtin": boolean,"key": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "audience"?: string,"created_at"?: string,"description"?: string | null,"id"?: never,"is_builtin"?: boolean,"key": string,"name": string
                  }
                  Update: {
                    "audience"?: string,"created_at"?: string,"description"?: string | null,"id"?: never,"is_builtin"?: boolean,"key"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"app_installs": {
                  Row: {
                    "device_id": string,"first_seen": string,"last_seen": string,"opens": number,"platform": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "device_id": string,"first_seen"?: string,"last_seen"?: string,"opens"?: number,"platform": string,"user_id"?: string | null
                  }
                  Update: {
                    "device_id"?: string,"first_seen"?: string,"last_seen"?: string,"opens"?: number,"platform"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"app_terms": {
                  Row: {
                    "app": string,"body_am": string,"body_en": string,"id": number,"published_at": string,"published_by": string | null,"title_am": string,"title_en": string,"updated_at": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "app": string,"body_am"?: string,"body_en": string,"id"?: never,"published_at"?: string,"published_by"?: string | null,"title_am"?: string,"title_en"?: string,"updated_at"?: string | null,"version": number
                  }
                  Update: {
                    "app"?: string,"body_am"?: string,"body_en"?: string,"id"?: never,"published_at"?: string,"published_by"?: string | null,"title_am"?: string,"title_en"?: string,"updated_at"?: string | null,"version"?: number
                  }
                  Relationships: [
                    
                  ]
                },"app_terms_drafts": {
                  Row: {
                    "app": string,"body_am": string,"body_en": string,"title_am": string,"title_en": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "app": string,"body_am"?: string,"body_en"?: string,"title_am"?: string,"title_en"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "app"?: string,"body_am"?: string,"body_en"?: string,"title_am"?: string,"title_en"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor_id": string | null,"actor_role": string | null,"after_data": Json | null,"before_data": Json | null,"created_at": string,"entity_id": string | null,"entity_type": string,"id": number,"metadata": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"actor_role"?: string | null,"after_data"?: Json | null,"before_data"?: Json | null,"created_at"?: string,"entity_id"?: string | null,"entity_type": string,"id"?: never,"metadata"?: NonNullable<Json>
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"actor_role"?: string | null,"after_data"?: Json | null,"before_data"?: Json | null,"created_at"?: string,"entity_id"?: string | null,"entity_type"?: string,"id"?: never,"metadata"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"bank_accounts": {
                  Row: {
                    "account_holder": string,"account_number": string,"bank_name": string,"branch": string | null,"created_at": string,"id": string,"instructions_am": string,"instructions_en": string,"is_active": boolean,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_holder": string,"account_number": string,"bank_name": string,"branch"?: string | null,"created_at"?: string,"id"?: string,"instructions_am"?: string,"instructions_en"?: string,"is_active"?: boolean,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "account_holder"?: string,"account_number"?: string,"bank_name"?: string,"branch"?: string | null,"created_at"?: string,"id"?: string,"instructions_am"?: string,"instructions_en"?: string,"is_active"?: boolean,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"blocked_emails": {
                  Row: {
                    "blocked_by": string | null,"created_at": string,"email": string,"reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "blocked_by"?: string | null,"created_at"?: string,"email": string,"reason": string
                  }
                  Update: {
                    "blocked_by"?: string | null,"created_at"?: string,"email"?: string,"reason"?: string
                  }
                  Relationships: [
                    
                  ]
                },"calendar_events": {
                  Row: {
                    "all_day": boolean,"created_at": string,"created_by": string | null,"description": string | null,"ends_at": string,"id": string,"kind": string,"location": string | null,"starts_at": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "all_day"?: boolean,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"ends_at": string,"id"?: string,"kind"?: string,"location"?: string | null,"starts_at": string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "all_day"?: boolean,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"ends_at"?: string,"id"?: string,"kind"?: string,"location"?: string | null,"starts_at"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "calendar_events_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"careers_page": {
                  Row: {
                    "heading": string,"hero_path": string | null,"hero_poster": string | null,"id": boolean,"intro": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "heading"?: string,"hero_path"?: string | null,"hero_poster"?: string | null,"id"?: boolean,"intro"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "heading"?: string,"hero_path"?: string | null,"hero_poster"?: string | null,"id"?: boolean,"intro"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"categories": {
                  Row: {
                    "created_at": string,"department": string,"description_am": string | null,"description_en": string | null,"id": string,"image_path": string | null,"is_active": boolean,"name_am": string,"name_en": string,"parent_id": string | null,"slug": string,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"department": string,"description_am"?: string | null,"description_en"?: string | null,"id"?: string,"image_path"?: string | null,"is_active"?: boolean,"name_am": string,"name_en": string,"parent_id"?: string | null,"slug": string,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"department"?: string,"description_am"?: string | null,"description_en"?: string | null,"id"?: string,"image_path"?: string | null,"is_active"?: boolean,"name_am"?: string,"name_en"?: string,"parent_id"?: string | null,"slug"?: string,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "categories_department_fkey"
      columns: ["department"]
isOneToOne: false
      referencedRelation: "departments"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "categories_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    }
                  ]
                },"chat_members": {
                  Row: {
                    "hidden_at": string | null,"joined_at": string,"last_read_id": number,"profile_id": string,"role": string,"room_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "hidden_at"?: string | null,"joined_at"?: string,"last_read_id"?: number,"profile_id": string,"role"?: string,"room_id": string
                  }
                  Update: {
                    "hidden_at"?: string | null,"joined_at"?: string,"last_read_id"?: number,"profile_id"?: string,"role"?: string,"room_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "chat_members_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "chat_members_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "chat_rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"chat_mentions": {
                  Row: {
                    "created_at": string,"is_all": boolean,"message_id": number,"profile_id": string,"room_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"is_all"?: boolean,"message_id": number,"profile_id": string,"room_id": string
                  }
                  Update: {
                    "created_at"?: string,"is_all"?: boolean,"message_id"?: number,"profile_id"?: string,"room_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "chat_mentions_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "chat_messages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "chat_mentions_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "chat_mentions_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "chat_rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"chat_messages": {
                  Row: {
                    "author_id": string | null,"body": string,"created_at": string,"deleted_at": string | null,"deleted_by": string | null,"edited_at": string | null,"id": number,"room_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string | null,"body": string,"created_at"?: string,"deleted_at"?: string | null,"deleted_by"?: string | null,"edited_at"?: string | null,"id"?: never,"room_id": string
                  }
                  Update: {
                    "author_id"?: string | null,"body"?: string,"created_at"?: string,"deleted_at"?: string | null,"deleted_by"?: string | null,"edited_at"?: string | null,"id"?: never,"room_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "chat_messages_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "chat_messages_deleted_by_fkey"
      columns: ["deleted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "chat_messages_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "chat_rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"chat_rooms": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"created_by": string | null,"direct_key": string | null,"id": string,"is_private": boolean,"kind": string,"last_message_at": string | null,"name": string | null,"topic": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"direct_key"?: string | null,"id"?: string,"is_private"?: boolean,"kind": string,"last_message_at"?: string | null,"name"?: string | null,"topic"?: string | null
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"direct_key"?: string | null,"id"?: string,"is_private"?: boolean,"kind"?: string,"last_message_at"?: string | null,"name"?: string | null,"topic"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "chat_rooms_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"courier_earnings": {
                  Row: {
                    "amount_etb": number,"commission_etb": number | null,"courier_id": string,"created_by": string | null,"earned_at": string,"full_amount_etb": number | null,"id": number,"kind": string,"order_id": string | null,"order_number": string,"payout_id": string | null,"reason": string | null,"trip_note": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_etb": number,"commission_etb"?: number | null,"courier_id": string,"created_by"?: string | null,"earned_at"?: string,"full_amount_etb"?: number | null,"id"?: never,"kind"?: string,"order_id"?: string | null,"order_number": string,"payout_id"?: string | null,"reason"?: string | null,"trip_note"?: string | null
                  }
                  Update: {
                    "amount_etb"?: number,"commission_etb"?: number | null,"courier_id"?: string,"created_by"?: string | null,"earned_at"?: string,"full_amount_etb"?: number | null,"id"?: never,"kind"?: string,"order_id"?: string | null,"order_number"?: string,"payout_id"?: string | null,"reason"?: string | null,"trip_note"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "courier_earnings_courier_id_fkey"
      columns: ["courier_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "courier_earnings_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "courier_earnings_payout_id_fkey"
      columns: ["payout_id"]
isOneToOne: false
      referencedRelation: "courier_payouts"
      referencedColumns: ["id"]
    }
                  ]
                },"courier_notifications": {
                  Row: {
                    "body": string | null,"courier_id": string,"created_at": string,"id": number,"kind": string,"order_id": string | null,"read_at": string | null,"ticket_id": string | null,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"courier_id": string,"created_at"?: string,"id"?: never,"kind": string,"order_id"?: string | null,"read_at"?: string | null,"ticket_id"?: string | null,"title": string
                  }
                  Update: {
                    "body"?: string | null,"courier_id"?: string,"created_at"?: string,"id"?: never,"kind"?: string,"order_id"?: string | null,"read_at"?: string | null,"ticket_id"?: string | null,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "courier_notifications_courier_id_fkey"
      columns: ["courier_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "courier_notifications_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "courier_notifications_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "support_tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"courier_offers": {
                  Row: {
                    "answered_at": string | null,"courier_id": string,"distance_km": number | null,"expires_at": string,"id": string,"offered_at": string,"order_id": string,"reason": string | null,"round": number,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answered_at"?: string | null,"courier_id": string,"distance_km"?: number | null,"expires_at": string,"id"?: string,"offered_at"?: string,"order_id": string,"reason"?: string | null,"round"?: number,"status"?: string
                  }
                  Update: {
                    "answered_at"?: string | null,"courier_id"?: string,"distance_km"?: number | null,"expires_at"?: string,"id"?: string,"offered_at"?: string,"order_id"?: string,"reason"?: string | null,"round"?: number,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "courier_offers_courier_id_fkey"
      columns: ["courier_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "courier_offers_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"courier_payouts": {
                  Row: {
                    "amount_etb": number,"bank_snapshot": Json | null,"courier_id": string,"deliveries": number,"id": string,"note": string | null,"paid_at": string,"paid_by": string | null,"period_end": string | null,"reference": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_etb": number,"bank_snapshot"?: Json | null,"courier_id": string,"deliveries": number,"id"?: string,"note"?: string | null,"paid_at"?: string,"paid_by"?: string | null,"period_end"?: string | null,"reference"?: string | null
                  }
                  Update: {
                    "amount_etb"?: number,"bank_snapshot"?: Json | null,"courier_id"?: string,"deliveries"?: number,"id"?: string,"note"?: string | null,"paid_at"?: string,"paid_by"?: string | null,"period_end"?: string | null,"reference"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "courier_payouts_courier_id_fkey"
      columns: ["courier_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"courier_profiles": {
                  Row: {
                    "available_zone_ids": (string)[],"created_at": string,"duty_device": string | null,"fee_override_etb": number | null,"insurance_company": string | null,"insurance_expiry": string | null,"insurance_policy": string | null,"last_accuracy_m": number | null,"last_lat": number | null,"last_lng": number | null,"last_located_at": string | null,"licence_expiry": string | null,"licence_number": string | null,"on_duty": boolean,"on_duty_since": string | null,"phone": string | null,"plate_number": string | null,"profile_id": string,"updated_at": string,"vehicle": string | null,"vehicle_make": string | null,"vehicle_model": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "available_zone_ids"?: (string)[],"created_at"?: string,"duty_device"?: string | null,"fee_override_etb"?: number | null,"insurance_company"?: string | null,"insurance_expiry"?: string | null,"insurance_policy"?: string | null,"last_accuracy_m"?: number | null,"last_lat"?: number | null,"last_lng"?: number | null,"last_located_at"?: string | null,"licence_expiry"?: string | null,"licence_number"?: string | null,"on_duty"?: boolean,"on_duty_since"?: string | null,"phone"?: string | null,"plate_number"?: string | null,"profile_id": string,"updated_at"?: string,"vehicle"?: string | null,"vehicle_make"?: string | null,"vehicle_model"?: string | null
                  }
                  Update: {
                    "available_zone_ids"?: (string)[],"created_at"?: string,"duty_device"?: string | null,"fee_override_etb"?: number | null,"insurance_company"?: string | null,"insurance_expiry"?: string | null,"insurance_policy"?: string | null,"last_accuracy_m"?: number | null,"last_lat"?: number | null,"last_lng"?: number | null,"last_located_at"?: string | null,"licence_expiry"?: string | null,"licence_number"?: string | null,"on_duty"?: boolean,"on_duty_since"?: string | null,"phone"?: string | null,"plate_number"?: string | null,"profile_id"?: string,"updated_at"?: string,"vehicle"?: string | null,"vehicle_make"?: string | null,"vehicle_model"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "courier_profiles_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"cron_runs": {
                  Row: {
                    "detail": NonNullable<Json>,"last_ok": boolean,"last_run_at": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "detail"?: NonNullable<Json>,"last_ok": boolean,"last_run_at": string,"name": string
                  }
                  Update: {
                    "detail"?: NonNullable<Json>,"last_ok"?: boolean,"last_run_at"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"customer_accounts": {
                  Row: {
                    "accepted_terms_at": string | null,"approval_status": string,"approved_at": string | null,"approved_by": string | null,"created_at": string,"date_of_birth": string | null,"deactivated_at": string | null,"deactivated_by": string | null,"deactivation_reason": string | null,"default_address": string | null,"default_zone_id": string | null,"document_verified_at": string | null,"full_name": string | null,"id": string,"identity_due_at": string,"identity_verified_at": string | null,"member_id": string,"phone": string | null,"phone_verified_at": string | null,"photo_path": string | null,"selfie_verified_at": string | null,"sex": string | null,"updated_at": string,"wallet_balance_etb": number
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_terms_at"?: string | null,"approval_status"?: string,"approved_at"?: string | null,"approved_by"?: string | null,"created_at"?: string,"date_of_birth"?: string | null,"deactivated_at"?: string | null,"deactivated_by"?: string | null,"deactivation_reason"?: string | null,"default_address"?: string | null,"default_zone_id"?: string | null,"document_verified_at"?: string | null,"full_name"?: string | null,"id": string,"identity_due_at"?: string,"identity_verified_at"?: string | null,"member_id": string,"phone"?: string | null,"phone_verified_at"?: string | null,"photo_path"?: string | null,"selfie_verified_at"?: string | null,"sex"?: string | null,"updated_at"?: string,"wallet_balance_etb"?: number
                  }
                  Update: {
                    "accepted_terms_at"?: string | null,"approval_status"?: string,"approved_at"?: string | null,"approved_by"?: string | null,"created_at"?: string,"date_of_birth"?: string | null,"deactivated_at"?: string | null,"deactivated_by"?: string | null,"deactivation_reason"?: string | null,"default_address"?: string | null,"default_zone_id"?: string | null,"document_verified_at"?: string | null,"full_name"?: string | null,"id"?: string,"identity_due_at"?: string,"identity_verified_at"?: string | null,"member_id"?: string,"phone"?: string | null,"phone_verified_at"?: string | null,"photo_path"?: string | null,"selfie_verified_at"?: string | null,"sex"?: string | null,"updated_at"?: string,"wallet_balance_etb"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_accounts_default_zone_id_fkey"
      columns: ["default_zone_id"]
isOneToOne: false
      referencedRelation: "delivery_zones"
      referencedColumns: ["id"]
    }
                  ]
                },"customer_carts": {
                  Row: {
                    "item_count": number,"items": NonNullable<Json>,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "item_count"?: number,"items"?: NonNullable<Json>,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "item_count"?: number,"items"?: NonNullable<Json>,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"customer_trusted_devices": {
                  Row: {
                    "created_at": string,"expires_at": string,"id": string,"last_used_at": string | null,"token_hash": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"expires_at": string,"id"?: string,"last_used_at"?: string | null,"token_hash": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"expires_at"?: string,"id"?: string,"last_used_at"?: string | null,"token_hash"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"customers": {
                  Row: {
                    "created_at": string,"email": string | null,"full_name": string,"id": string,"last_order_at": string | null,"order_count": number,"phone": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email"?: string | null,"full_name": string,"id"?: string,"last_order_at"?: string | null,"order_count"?: number,"phone": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string | null,"full_name"?: string,"id"?: string,"last_order_at"?: string | null,"order_count"?: number,"phone"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"delivery_zones": {
                  Row: {
                    "created_at": string,"estimated_days": string | null,"fee_etb": number,"id": string,"is_active": boolean,"name_am": string,"name_en": string,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"estimated_days"?: string | null,"fee_etb": number,"id"?: string,"is_active"?: boolean,"name_am": string,"name_en": string,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"estimated_days"?: string | null,"fee_etb"?: number,"id"?: string,"is_active"?: boolean,"name_am"?: string,"name_en"?: string,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"departments": {
                  Row: {
                    "created_at": string,"description_am": string,"description_en": string,"is_visible": boolean,"key": string,"name_am": string,"name_en": string,"sells_products": boolean,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description_am"?: string,"description_en"?: string,"is_visible"?: boolean,"key": string,"name_am": string,"name_en": string,"sells_products"?: boolean,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"description_am"?: string,"description_en"?: string,"is_visible"?: boolean,"key"?: string,"name_am"?: string,"name_en"?: string,"sells_products"?: boolean,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"documents": {
                  Row: {
                    "created_at": string,"expires_on": string | null,"file_path": string,"id": string,"issued_on": string | null,"kind": string,"mime": string,"notes": string | null,"profile_id": string | null,"shop_id": string | null,"size_bytes": number,"title": string,"uploaded_by": string | null,"vehicle_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"expires_on"?: string | null,"file_path": string,"id"?: string,"issued_on"?: string | null,"kind": string,"mime": string,"notes"?: string | null,"profile_id"?: string | null,"shop_id"?: string | null,"size_bytes": number,"title": string,"uploaded_by"?: string | null,"vehicle_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"expires_on"?: string | null,"file_path"?: string,"id"?: string,"issued_on"?: string | null,"kind"?: string,"mime"?: string,"notes"?: string | null,"profile_id"?: string | null,"shop_id"?: string | null,"size_bytes"?: number,"title"?: string,"uploaded_by"?: string | null,"vehicle_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "documents_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "documents_shop_id_fkey"
      columns: ["shop_id"]
isOneToOne: false
      referencedRelation: "partner_shops"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "documents_vehicle_id_fkey"
      columns: ["vehicle_id"]
isOneToOne: false
      referencedRelation: "vehicles"
      referencedColumns: ["id"]
    }
                  ]
                },"email_verifications": {
                  Row: {
                    "email": string,"user_id": string,"verified_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "email": string,"user_id": string,"verified_at"?: string
                  }
                  Update: {
                    "email"?: string,"user_id"?: string,"verified_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"employee_events": {
                  Row: {
                    "created_at": string,"created_by": string | null,"employee_id": string,"id": number,"kind": string,"note": string | null,"ticket_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"employee_id": string,"id"?: never,"kind": string,"note"?: string | null,"ticket_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"employee_id"?: string,"id"?: never,"kind"?: string,"note"?: string | null,"ticket_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "employee_events_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employee_events_employee_id_fkey"
      columns: ["employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employee_events_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "internal_tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"employees": {
                  Row: {
                    "about": string | null,"access_blocked": boolean,"annual_leave_days": number,"auto_started": boolean,"created_at": string,"created_by": string | null,"emergency_name": string | null,"emergency_phone": string | null,"employee_no": string,"employment_type": string,"end_date": string | null,"full_name": string,"id": string,"job_title": string,"leave_from": string | null,"leave_kind": string | null,"leave_until": string | null,"level": string | null,"linkedin_url": string | null,"location": string | null,"manager_id": string | null,"personal_email": string | null,"phone": string | null,"photo_path": string | null,"profile_id": string | null,"start_date": string,"status": string,"team_id": number | null,"termination_date": string | null,"termination_kind": string | null,"termination_reason": string | null,"updated_at": string,"updated_by": string | null,"weekly_hours": number | null,"work_email": string | null,"work_schedule": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "about"?: string | null,"access_blocked"?: boolean,"annual_leave_days"?: number,"auto_started"?: boolean,"created_at"?: string,"created_by"?: string | null,"emergency_name"?: string | null,"emergency_phone"?: string | null,"employee_no"?: string,"employment_type"?: string,"end_date"?: string | null,"full_name": string,"id"?: string,"job_title": string,"leave_from"?: string | null,"leave_kind"?: string | null,"leave_until"?: string | null,"level"?: string | null,"linkedin_url"?: string | null,"location"?: string | null,"manager_id"?: string | null,"personal_email"?: string | null,"phone"?: string | null,"photo_path"?: string | null,"profile_id"?: string | null,"start_date": string,"status"?: string,"team_id"?: number | null,"termination_date"?: string | null,"termination_kind"?: string | null,"termination_reason"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"weekly_hours"?: number | null,"work_email"?: string | null,"work_schedule"?: string | null
                  }
                  Update: {
                    "about"?: string | null,"access_blocked"?: boolean,"annual_leave_days"?: number,"auto_started"?: boolean,"created_at"?: string,"created_by"?: string | null,"emergency_name"?: string | null,"emergency_phone"?: string | null,"employee_no"?: string,"employment_type"?: string,"end_date"?: string | null,"full_name"?: string,"id"?: string,"job_title"?: string,"leave_from"?: string | null,"leave_kind"?: string | null,"leave_until"?: string | null,"level"?: string | null,"linkedin_url"?: string | null,"location"?: string | null,"manager_id"?: string | null,"personal_email"?: string | null,"phone"?: string | null,"photo_path"?: string | null,"profile_id"?: string | null,"start_date"?: string,"status"?: string,"team_id"?: number | null,"termination_date"?: string | null,"termination_kind"?: string | null,"termination_reason"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"weekly_hours"?: number | null,"work_email"?: string | null,"work_schedule"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "employees_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employees_manager_id_fkey"
      columns: ["manager_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employees_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employees_team_id_fkey"
      columns: ["team_id"]
isOneToOne: false
      referencedRelation: "staff_teams"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employees_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"fikir_conversations": {
                  Row: {
                    "app": string,"id": string,"lang": string,"last_message_at": string,"message_count": number,"started_at": string,"ticket_id": string | null,"ticket_number": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "app": string,"id"?: string,"lang"?: string,"last_message_at"?: string,"message_count"?: number,"started_at"?: string,"ticket_id"?: string | null,"ticket_number"?: string | null,"user_id": string
                  }
                  Update: {
                    "app"?: string,"id"?: string,"lang"?: string,"last_message_at"?: string,"message_count"?: number,"started_at"?: string,"ticket_id"?: string | null,"ticket_number"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "fikir_conversations_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "support_tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"fikir_intents": {
                  Row: {
                    "app": string,"article_id": string | null,"created_at": string,"id": string,"is_active": boolean,"name": string,"phrases": (string)[],"reply_am": string,"reply_en": string
                  }
                  ComputedFields: never
                  Insert: {
                    "app": string,"article_id"?: string | null,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name": string,"phrases": (string)[],"reply_am"?: string,"reply_en"?: string
                  }
                  Update: {
                    "app"?: string,"article_id"?: string | null,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"phrases"?: (string)[],"reply_am"?: string,"reply_en"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "fikir_intents_article_id_fkey"
      columns: ["article_id"]
isOneToOne: false
      referencedRelation: "kb_articles"
      referencedColumns: ["id"]
    }
                  ]
                },"fikir_messages": {
                  Row: {
                    "article_ids": (string)[],"body": string,"confidence": number | null,"conversation_id": string,"created_at": string,"feedback": number | null,"id": number,"outcome": string | null,"role": string
                  }
                  ComputedFields: never
                  Insert: {
                    "article_ids"?: (string)[],"body": string,"confidence"?: number | null,"conversation_id": string,"created_at"?: string,"feedback"?: number | null,"id"?: never,"outcome"?: string | null,"role": string
                  }
                  Update: {
                    "article_ids"?: (string)[],"body"?: string,"confidence"?: number | null,"conversation_id"?: string,"created_at"?: string,"feedback"?: number | null,"id"?: never,"outcome"?: string | null,"role"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "fikir_messages_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "fikir_conversations"
      referencedColumns: ["id"]
    }
                  ]
                },"fikir_settings": {
                  Row: {
                    "avatar": string,"clarify_gap": number,"daily_limit": number,"enabled": boolean,"id": boolean,"min_score": number,"name": string,"related_score": number,"retention_days": number,"suggestions": NonNullable<Json>,"templates": NonNullable<Json>,"updated_at": string,"updated_by": string | null,"welcome_am": string,"welcome_en": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar"?: string,"clarify_gap"?: number,"daily_limit"?: number,"enabled"?: boolean,"id"?: boolean,"min_score"?: number,"name"?: string,"related_score"?: number,"retention_days"?: number,"suggestions"?: NonNullable<Json>,"templates"?: NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null,"welcome_am"?: string,"welcome_en"?: string
                  }
                  Update: {
                    "avatar"?: string,"clarify_gap"?: number,"daily_limit"?: number,"enabled"?: boolean,"id"?: boolean,"min_score"?: number,"name"?: string,"related_score"?: number,"retention_days"?: number,"suggestions"?: NonNullable<Json>,"templates"?: NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null,"welcome_am"?: string,"welcome_en"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "fikir_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"fikir_synonyms": {
                  Row: {
                    "app": string | null,"created_at": string,"id": string,"synonyms": (string)[],"term": string
                  }
                  ComputedFields: never
                  Insert: {
                    "app"?: string | null,"created_at"?: string,"id"?: string,"synonyms": (string)[],"term": string
                  }
                  Update: {
                    "app"?: string | null,"created_at"?: string,"id"?: string,"synonyms"?: (string)[],"term"?: string
                  }
                  Relationships: [
                    
                  ]
                },"homepage_banners": {
                  Row: {
                    "created_at": string,"ends_at": string | null,"id": string,"image_path": string,"is_active": boolean,"link_href": string | null,"sort_order": number,"starts_at": string | null,"subtitle_am": string,"subtitle_en": string,"title_am": string,"title_en": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"ends_at"?: string | null,"id"?: string,"image_path": string,"is_active"?: boolean,"link_href"?: string | null,"sort_order"?: number,"starts_at"?: string | null,"subtitle_am"?: string,"subtitle_en"?: string,"title_am": string,"title_en": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"ends_at"?: string | null,"id"?: string,"image_path"?: string,"is_active"?: boolean,"link_href"?: string | null,"sort_order"?: number,"starts_at"?: string | null,"subtitle_am"?: string,"subtitle_en"?: string,"title_am"?: string,"title_en"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"hr_course_assignments": {
                  Row: {
                    "assigned_at": string,"assigned_by": string | null,"attempts": number,"completed_at": string | null,"course_id": string,"due_on": string | null,"id": string,"profile_id": string,"score": number | null,"started_at": string | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_at"?: string,"assigned_by"?: string | null,"attempts"?: number,"completed_at"?: string | null,"course_id": string,"due_on"?: string | null,"id"?: string,"profile_id": string,"score"?: number | null,"started_at"?: string | null,"status"?: string
                  }
                  Update: {
                    "assigned_at"?: string,"assigned_by"?: string | null,"attempts"?: number,"completed_at"?: string | null,"course_id"?: string,"due_on"?: string | null,"id"?: string,"profile_id"?: string,"score"?: number | null,"started_at"?: string | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "hr_course_assignments_assigned_by_fkey"
      columns: ["assigned_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "hr_course_assignments_course_id_fkey"
      columns: ["course_id"]
isOneToOne: false
      referencedRelation: "hr_courses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "hr_course_assignments_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"hr_course_questions": {
                  Row: {
                    "correct": number,"course_id": string,"id": string,"options": NonNullable<Json>,"position": number,"question": string
                  }
                  ComputedFields: never
                  Insert: {
                    "correct": number,"course_id": string,"id"?: string,"options": NonNullable<Json>,"position": number,"question": string
                  }
                  Update: {
                    "correct"?: number,"course_id"?: string,"id"?: string,"options"?: NonNullable<Json>,"position"?: number,"question"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "hr_course_questions_course_id_fkey"
      columns: ["course_id"]
isOneToOne: false
      referencedRelation: "hr_courses"
      referencedColumns: ["id"]
    }
                  ]
                },"hr_courses": {
                  Row: {
                    "created_at": string,"created_by": string | null,"description": string | null,"id": string,"is_active": boolean,"minutes": number | null,"pass_mark": number,"title": string,"updated_at": string,"url": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"is_active"?: boolean,"minutes"?: number | null,"pass_mark"?: number,"title": string,"updated_at"?: string,"url": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"is_active"?: boolean,"minutes"?: number | null,"pass_mark"?: number,"title"?: string,"updated_at"?: string,"url"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "hr_courses_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"hr_leave_requests": {
                  Row: {
                    "created_at": string,"days": number,"end_date": string,"full_name": string,"hr_at": string | null,"hr_by": string | null,"hr_note": string | null,"id": string,"kind": string,"manager_at": string | null,"manager_id": string | null,"manager_note": string | null,"profile_id": string,"reason": string | null,"start_date": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"days": number,"end_date": string,"full_name"?: string,"hr_at"?: string | null,"hr_by"?: string | null,"hr_note"?: string | null,"id"?: string,"kind": string,"manager_at"?: string | null,"manager_id"?: string | null,"manager_note"?: string | null,"profile_id": string,"reason"?: string | null,"start_date": string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"days"?: number,"end_date"?: string,"full_name"?: string,"hr_at"?: string | null,"hr_by"?: string | null,"hr_note"?: string | null,"id"?: string,"kind"?: string,"manager_at"?: string | null,"manager_id"?: string | null,"manager_note"?: string | null,"profile_id"?: string,"reason"?: string | null,"start_date"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "hr_leave_requests_hr_by_fkey"
      columns: ["hr_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "hr_leave_requests_manager_id_fkey"
      columns: ["manager_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "hr_leave_requests_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"hr_news": {
                  Row: {
                    "body": string,"created_at": string,"created_by": string | null,"id": string,"link_url": string | null,"needs_ack": boolean,"pinned": boolean,"published_at": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"link_url"?: string | null,"needs_ack"?: boolean,"pinned"?: boolean,"published_at"?: string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"link_url"?: string | null,"needs_ack"?: boolean,"pinned"?: boolean,"published_at"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "hr_news_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"hr_news_reads": {
                  Row: {
                    "news_id": string,"profile_id": string,"read_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "news_id": string,"profile_id": string,"read_at"?: string
                  }
                  Update: {
                    "news_id"?: string,"profile_id"?: string,"read_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "hr_news_reads_news_id_fkey"
      columns: ["news_id"]
isOneToOne: false
      referencedRelation: "hr_news"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "hr_news_reads_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"hr_ticket_templates": {
                  Row: {
                    "body": string,"is_active": boolean,"key": string,"priority": string,"title": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"is_active"?: boolean,"key": string,"priority"?: string,"title": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "body"?: string,"is_active"?: boolean,"key"?: string,"priority"?: string,"title"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "hr_ticket_templates_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"identity_checks": {
                  Row: {
                    "doc_back_path": string | null,"doc_expiry": string | null,"doc_front_path": string | null,"doc_number": string | null,"doc_type": string | null,"id": string,"part": string,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"selfie_path": string | null,"status": string,"submitted_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "doc_back_path"?: string | null,"doc_expiry"?: string | null,"doc_front_path"?: string | null,"doc_number"?: string | null,"doc_type"?: string | null,"id"?: string,"part": string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"selfie_path"?: string | null,"status"?: string,"submitted_at"?: string,"user_id": string
                  }
                  Update: {
                    "doc_back_path"?: string | null,"doc_expiry"?: string | null,"doc_front_path"?: string | null,"doc_number"?: string | null,"doc_type"?: string | null,"id"?: string,"part"?: string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"selfie_path"?: string | null,"status"?: string,"submitted_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"internal_ticket_messages": {
                  Row: {
                    "author_id": string | null,"body": string,"created_at": string,"id": number,"is_system": boolean,"ticket_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string | null,"body": string,"created_at"?: string,"id"?: never,"is_system"?: boolean,"ticket_id": string
                  }
                  Update: {
                    "author_id"?: string | null,"body"?: string,"created_at"?: string,"id"?: never,"is_system"?: boolean,"ticket_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "internal_ticket_messages_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "internal_ticket_messages_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "internal_tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"internal_ticket_templates": {
                  Row: {
                    "body_hint": string | null,"category": string,"id": number,"is_active": boolean,"kind": string,"labels": NonNullable<Json>,"name": string,"sort_order": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body_hint"?: string | null,"category"?: string,"id"?: never,"is_active"?: boolean,"kind": string,"labels"?: NonNullable<Json>,"name": string,"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "body_hint"?: string | null,"category"?: string,"id"?: never,"is_active"?: boolean,"kind"?: string,"labels"?: NonNullable<Json>,"name"?: string,"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "internal_ticket_templates_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"internal_tickets": {
                  Row: {
                    "affected_service": string | null,"assignee_id": string | null,"assignment_group": number | null,"body": string,"caller_kind": string | null,"caller_order_id": string | null,"caller_phone": string | null,"caller_profile_id": string | null,"caller_shop_id": string | null,"category": string,"created_at": string,"decided_at": string | null,"decided_by": string | null,"decision_note": string | null,"fields": NonNullable<Json>,"for_profile_id": string | null,"id": string,"impact": string | null,"kind": string,"last_activity_at": string,"last_activity_by": string | null,"legacy_number": string | null,"number": string,"priority": string,"priority_set_by": string | null,"record_type": string,"related_number": string | null,"requested_permission": string | null,"requester_id": string,"requester_seen_at": string,"resolution_code": string | null,"resolution_notes": string | null,"resolved_at": string | null,"resolved_by": string | null,"status": string,"template_id": number | null,"title": string,"urgency": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "affected_service"?: string | null,"assignee_id"?: string | null,"assignment_group"?: number | null,"body": string,"caller_kind"?: string | null,"caller_order_id"?: string | null,"caller_phone"?: string | null,"caller_profile_id"?: string | null,"caller_shop_id"?: string | null,"category": string,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"fields"?: NonNullable<Json>,"for_profile_id"?: string | null,"id"?: string,"impact"?: string | null,"kind": string,"last_activity_at"?: string,"last_activity_by"?: string | null,"legacy_number"?: string | null,"number": string,"priority"?: string,"priority_set_by"?: string | null,"record_type"?: string,"related_number"?: string | null,"requested_permission"?: string | null,"requester_id": string,"requester_seen_at"?: string,"resolution_code"?: string | null,"resolution_notes"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"status": string,"template_id"?: number | null,"title": string,"urgency"?: string | null
                  }
                  Update: {
                    "affected_service"?: string | null,"assignee_id"?: string | null,"assignment_group"?: number | null,"body"?: string,"caller_kind"?: string | null,"caller_order_id"?: string | null,"caller_phone"?: string | null,"caller_profile_id"?: string | null,"caller_shop_id"?: string | null,"category"?: string,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"fields"?: NonNullable<Json>,"for_profile_id"?: string | null,"id"?: string,"impact"?: string | null,"kind"?: string,"last_activity_at"?: string,"last_activity_by"?: string | null,"legacy_number"?: string | null,"number"?: string,"priority"?: string,"priority_set_by"?: string | null,"record_type"?: string,"related_number"?: string | null,"requested_permission"?: string | null,"requester_id"?: string,"requester_seen_at"?: string,"resolution_code"?: string | null,"resolution_notes"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"status"?: string,"template_id"?: number | null,"title"?: string,"urgency"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "internal_tickets_assignee_id_fkey"
      columns: ["assignee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "internal_tickets_assignment_group_fkey"
      columns: ["assignment_group"]
isOneToOne: false
      referencedRelation: "staff_teams"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "internal_tickets_caller_order_id_fkey"
      columns: ["caller_order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "internal_tickets_caller_shop_id_fkey"
      columns: ["caller_shop_id"]
isOneToOne: false
      referencedRelation: "partner_shops"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "internal_tickets_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "internal_tickets_for_profile_id_fkey"
      columns: ["for_profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "internal_tickets_last_activity_by_fkey"
      columns: ["last_activity_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "internal_tickets_priority_set_by_fkey"
      columns: ["priority_set_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "internal_tickets_requested_permission_fkey"
      columns: ["requested_permission"]
isOneToOne: false
      referencedRelation: "admin_permissions"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "internal_tickets_requester_id_fkey"
      columns: ["requester_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "internal_tickets_resolved_by_fkey"
      columns: ["resolved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "internal_tickets_template_id_fkey"
      columns: ["template_id"]
isOneToOne: false
      referencedRelation: "internal_ticket_templates"
      referencedColumns: ["id"]
    }
                  ]
                },"inventory_movements": {
                  Row: {
                    "actor_id": string | null,"change": number,"created_at": string,"id": number,"note": string | null,"order_id": string | null,"product_id": string,"quantity_after": number,"reason": Database["public"]['Enums']["inventory_reason"]
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"change": number,"created_at"?: string,"id"?: never,"note"?: string | null,"order_id"?: string | null,"product_id": string,"quantity_after": number,"reason": Database["public"]['Enums']["inventory_reason"]
                  }
                  Update: {
                    "actor_id"?: string | null,"change"?: number,"created_at"?: string,"id"?: never,"note"?: string | null,"order_id"?: string | null,"product_id"?: string,"quantity_after"?: number,"reason"?: Database["public"]['Enums']["inventory_reason"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "inventory_movements_order_fk"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_movements_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"job_posts": {
                  Row: {
                    "about_us": string | null,"apply_email": string | null,"apply_url": string | null,"closes_on": string | null,"created_at": string,"created_by": string | null,"department": string,"description": string,"employment_type": string,"id": string,"is_published": boolean,"location": string,"published_at": string,"slug": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "about_us"?: string | null,"apply_email"?: string | null,"apply_url"?: string | null,"closes_on"?: string | null,"created_at"?: string,"created_by"?: string | null,"department": string,"description": string,"employment_type"?: string,"id"?: string,"is_published"?: boolean,"location": string,"published_at"?: string,"slug": string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "about_us"?: string | null,"apply_email"?: string | null,"apply_url"?: string | null,"closes_on"?: string | null,"created_at"?: string,"created_by"?: string | null,"department"?: string,"description"?: string,"employment_type"?: string,"id"?: string,"is_published"?: boolean,"location"?: string,"published_at"?: string,"slug"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"kb_articles": {
                  Row: {
                    "app": string,"body_am": string,"body_en": string,"category": string,"created_at": string,"id": string,"slug": string,"sort_order": number,"status": string,"summary_am": string,"summary_en": string,"tags": (string)[],"title_am": string,"title_en": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "app": string,"body_am"?: string,"body_en": string,"category"?: string,"created_at"?: string,"id"?: string,"slug": string,"sort_order"?: number,"status"?: string,"summary_am"?: string,"summary_en"?: string,"tags"?: (string)[],"title_am"?: string,"title_en": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "app"?: string,"body_am"?: string,"body_en"?: string,"category"?: string,"created_at"?: string,"id"?: string,"slug"?: string,"sort_order"?: number,"status"?: string,"summary_am"?: string,"summary_en"?: string,"tags"?: (string)[],"title_am"?: string,"title_en"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "kb_articles_category_fk"
      columns: ["app","category"]
isOneToOne: false
      referencedRelation: "kb_categories"
      referencedColumns: ["app","name_en"]
    },{
      foreignKeyName: "kb_articles_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"kb_categories": {
                  Row: {
                    "app": string,"created_at": string,"id": string,"name_am": string,"name_en": string,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "app": string,"created_at"?: string,"id"?: string,"name_am"?: string,"name_en": string,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "app"?: string,"created_at"?: string,"id"?: string,"name_am"?: string,"name_en"?: string,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"kpi_targets": {
                  Row: {
                    "id": string,"metric": string,"period": string,"profile_id": string | null,"target": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"metric": string,"period": string,"profile_id"?: string | null,"target": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: string,"metric"?: string,"period"?: string,"profile_id"?: string | null,"target"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "kpi_targets_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"login_lockouts": {
                  Row: {
                    "email": string,"failures": number,"last_failed_at": string | null,"last_where": string | null,"lock_count": number,"locked_at": string | null,"locked_until": string | null,"unlock_reason": string | null,"unlocked_at": string | null,"unlocked_by": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "email": string,"failures"?: number,"last_failed_at"?: string | null,"last_where"?: string | null,"lock_count"?: number,"locked_at"?: string | null,"locked_until"?: string | null,"unlock_reason"?: string | null,"unlocked_at"?: string | null,"unlocked_by"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "email"?: string,"failures"?: number,"last_failed_at"?: string | null,"last_where"?: string | null,"lock_count"?: number,"locked_at"?: string | null,"locked_until"?: string | null,"unlock_reason"?: string | null,"unlocked_at"?: string | null,"unlocked_by"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "login_lockouts_unlocked_by_fkey"
      columns: ["unlocked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"news_posts": {
                  Row: {
                    "body_am": string | null,"body_en": string,"cover_path": string,"created_at": string,"created_by": string | null,"gallery": (string)[],"id": string,"is_pinned": boolean,"is_published": boolean,"published_at": string,"slug": string,"summary_am": string | null,"summary_en": string,"title_am": string | null,"title_en": string,"updated_at": string,"video_path": string | null,"video_url": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body_am"?: string | null,"body_en": string,"cover_path": string,"created_at"?: string,"created_by"?: string | null,"gallery"?: (string)[],"id"?: string,"is_pinned"?: boolean,"is_published"?: boolean,"published_at"?: string,"slug": string,"summary_am"?: string | null,"summary_en": string,"title_am"?: string | null,"title_en": string,"updated_at"?: string,"video_path"?: string | null,"video_url"?: string | null
                  }
                  Update: {
                    "body_am"?: string | null,"body_en"?: string,"cover_path"?: string,"created_at"?: string,"created_by"?: string | null,"gallery"?: (string)[],"id"?: string,"is_pinned"?: boolean,"is_published"?: boolean,"published_at"?: string,"slug"?: string,"summary_am"?: string | null,"summary_en"?: string,"title_am"?: string | null,"title_en"?: string,"updated_at"?: string,"video_path"?: string | null,"video_url"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"notifications_outbox": {
                  Row: {
                    "attachment_bucket": string | null,"attachment_path": string | null,"attempts": number,"channel": string,"created_at": string,"dedupe_key": string,"event_type": string,"id": number,"last_error": string | null,"locked_until": string | null,"max_attempts": number,"next_attempt_at": string,"payload": NonNullable<Json>,"recipient_user_id": string | null,"sent_at": string | null,"status": Database["public"]['Enums']["notification_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "attachment_bucket"?: string | null,"attachment_path"?: string | null,"attempts"?: number,"channel"?: string,"created_at"?: string,"dedupe_key": string,"event_type": string,"id"?: never,"last_error"?: string | null,"locked_until"?: string | null,"max_attempts"?: number,"next_attempt_at"?: string,"payload": NonNullable<Json>,"recipient_user_id"?: string | null,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["notification_status"]
                  }
                  Update: {
                    "attachment_bucket"?: string | null,"attachment_path"?: string | null,"attempts"?: number,"channel"?: string,"created_at"?: string,"dedupe_key"?: string,"event_type"?: string,"id"?: never,"last_error"?: string | null,"locked_until"?: string | null,"max_attempts"?: number,"next_attempt_at"?: string,"payload"?: NonNullable<Json>,"recipient_user_id"?: string | null,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["notification_status"]
                  }
                  Relationships: [
                    
                  ]
                },"online_payment_settings": {
                  Row: {
                    "enabled": boolean,"id": boolean,"provider": string,"test_emails": (string)[],"test_mode": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "enabled"?: boolean,"id"?: boolean,"provider"?: string,"test_emails"?: (string)[],"test_mode"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "enabled"?: boolean,"id"?: boolean,"provider"?: string,"test_emails"?: (string)[],"test_mode"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"order_feedback": {
                  Row: {
                    "comment": string,"created_at": string,"order_id": string,"rating": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "comment"?: string,"created_at"?: string,"order_id": string,"rating": number,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "comment"?: string,"created_at"?: string,"order_id"?: string,"rating"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_feedback_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"order_items": {
                  Row: {
                    "created_at": string,"id": string,"item_type": Database["public"]['Enums']["order_item_type"],"line_total_etb": number,"name_am": string,"name_en": string,"order_id": string,"product_id": string | null,"quantity": number,"sku": string | null,"unit_price_etb": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"item_type": Database["public"]['Enums']["order_item_type"],"line_total_etb": number,"name_am": string,"name_en": string,"order_id": string,"product_id"?: string | null,"quantity": number,"sku"?: string | null,"unit_price_etb": number
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"item_type"?: Database["public"]['Enums']["order_item_type"],"line_total_etb"?: number,"name_am"?: string,"name_en"?: string,"order_id"?: string,"product_id"?: string | null,"quantity"?: number,"sku"?: string | null,"unit_price_etb"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_items_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"order_notes": {
                  Row: {
                    "author_id": string,"body": string,"created_at": string,"id": string,"order_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string,"body": string,"created_at"?: string,"id"?: string,"order_id": string
                  }
                  Update: {
                    "author_id"?: string,"body"?: string,"created_at"?: string,"id"?: string,"order_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_notes_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"order_refunds": {
                  Row: {
                    "amount_etb": number,"created_at": string,"created_by": string | null,"id": string,"method": string,"order_id": string,"reason": string,"reason_kind": string,"reference": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_etb": number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"method": string,"order_id": string,"reason": string,"reason_kind": string,"reference"?: string | null
                  }
                  Update: {
                    "amount_etb"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"method"?: string,"order_id"?: string,"reason"?: string,"reason_kind"?: string,"reference"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_refunds_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"order_shop_parts": {
                  Row: {
                    "accept_due_at": string | null,"accepted_at": string | null,"accepted_by": string | null,"cancel_reason": string | null,"cancelled_by": string | null,"collected_at": string | null,"commission_etb": number,"commission_pct": number,"created_at": string,"discount_etb": number,"handoff_code": string | null,"handoff_tries": number,"id": string,"order_id": string,"overdue_alerted_at": string | null,"payout_etb": number,"ready_at": string | null,"refunded_etb": number,"shop_id": string,"status": string,"subtotal_etb": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accept_due_at"?: string | null,"accepted_at"?: string | null,"accepted_by"?: string | null,"cancel_reason"?: string | null,"cancelled_by"?: string | null,"collected_at"?: string | null,"commission_etb": number,"commission_pct": number,"created_at"?: string,"discount_etb"?: number,"handoff_code"?: string | null,"handoff_tries"?: number,"id"?: string,"order_id": string,"overdue_alerted_at"?: string | null,"payout_etb": number,"ready_at"?: string | null,"refunded_etb"?: number,"shop_id": string,"status"?: string,"subtotal_etb": number,"updated_at"?: string
                  }
                  Update: {
                    "accept_due_at"?: string | null,"accepted_at"?: string | null,"accepted_by"?: string | null,"cancel_reason"?: string | null,"cancelled_by"?: string | null,"collected_at"?: string | null,"commission_etb"?: number,"commission_pct"?: number,"created_at"?: string,"discount_etb"?: number,"handoff_code"?: string | null,"handoff_tries"?: number,"id"?: string,"order_id"?: string,"overdue_alerted_at"?: string | null,"payout_etb"?: number,"ready_at"?: string | null,"refunded_etb"?: number,"shop_id"?: string,"status"?: string,"subtotal_etb"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_shop_parts_accepted_by_fkey"
      columns: ["accepted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_shop_parts_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_shop_parts_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_shop_parts_shop_id_fkey"
      columns: ["shop_id"]
isOneToOne: false
      referencedRelation: "partner_shops"
      referencedColumns: ["id"]
    }
                  ]
                },"order_status_history": {
                  Row: {
                    "changed_by": string | null,"created_at": string,"from_payment_status": Database["public"]['Enums']["payment_status"] | null,"from_status": Database["public"]['Enums']["order_status"] | null,"id": number,"note": string | null,"order_id": string,"to_payment_status": Database["public"]['Enums']["payment_status"],"to_status": Database["public"]['Enums']["order_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_by"?: string | null,"created_at"?: string,"from_payment_status"?: Database["public"]['Enums']["payment_status"] | null,"from_status"?: Database["public"]['Enums']["order_status"] | null,"id"?: never,"note"?: string | null,"order_id": string,"to_payment_status": Database["public"]['Enums']["payment_status"],"to_status": Database["public"]['Enums']["order_status"]
                  }
                  Update: {
                    "changed_by"?: string | null,"created_at"?: string,"from_payment_status"?: Database["public"]['Enums']["payment_status"] | null,"from_status"?: Database["public"]['Enums']["order_status"] | null,"id"?: never,"note"?: string | null,"order_id"?: string,"to_payment_status"?: Database["public"]['Enums']["payment_status"],"to_status"?: Database["public"]['Enums']["order_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_status_history_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"orders": {
                  Row: {
                    "access_token_hash": string,"address_line": string | null,"assigned_to": string | null,"at_shop_at": string | null,"bank_account_id": string | null,"bank_snapshot": NonNullable<Json>,"cancelled_at": string | null,"channel": string,"city": string | null,"collect_shop_id": string | null,"courier_assigned_at": string | null,"courier_commission_pct": number | null,"courier_id": string | null,"courier_search_failed_at": string | null,"courier_search_round": number,"created_at": string,"currency": string,"customer_id": string,"customer_name": string,"customer_phone": string,"delivered_at": string | null,"delivery_attempts": number,"delivery_code": string | null,"delivery_code_tries": number,"delivery_fail_reason": string | null,"delivery_failed_at": string | null,"delivery_fee_etb": number,"delivery_fee_full_etb": number | null,"delivery_instructions": string | null,"delivery_km": number | null,"delivery_zone_id": string | null,"discount_etb": number,"fulfillment_method": Database["public"]['Enums']["fulfillment_method"],"handoff_courier_at": string | null,"handoff_courier_code": string | null,"handoff_shop_at": string | null,"handoff_shop_code": string | null,"handoff_tries": number,"id": string,"idempotency_key": string,"locale": string,"order_number": string,"partner_shop_id": string | null,"partner_snapshot": Json | null,"payment_due_at": string,"payment_method": string,"payment_status": Database["public"]['Enums']["payment_status"],"payment_verified_at": string | null,"payment_verified_by": string | null,"picked_up_at": string | null,"promotion_id": string | null,"ready_at": string | null,"refunded_etb": number,"shops_accepted_at": string | null,"status": Database["public"]['Enums']["order_status"],"subtotal_etb": number,"total_etb": number,"tracking_code_hash": string,"updated_at": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "access_token_hash": string,"address_line"?: string | null,"assigned_to"?: string | null,"at_shop_at"?: string | null,"bank_account_id"?: string | null,"bank_snapshot": NonNullable<Json>,"cancelled_at"?: string | null,"channel"?: string,"city"?: string | null,"collect_shop_id"?: string | null,"courier_assigned_at"?: string | null,"courier_commission_pct"?: number | null,"courier_id"?: string | null,"courier_search_failed_at"?: string | null,"courier_search_round"?: number,"created_at"?: string,"currency"?: string,"customer_id": string,"customer_name": string,"customer_phone": string,"delivered_at"?: string | null,"delivery_attempts"?: number,"delivery_code"?: string | null,"delivery_code_tries"?: number,"delivery_fail_reason"?: string | null,"delivery_failed_at"?: string | null,"delivery_fee_etb"?: number,"delivery_fee_full_etb"?: number | null,"delivery_instructions"?: string | null,"delivery_km"?: number | null,"delivery_zone_id"?: string | null,"discount_etb"?: number,"fulfillment_method": Database["public"]['Enums']["fulfillment_method"],"handoff_courier_at"?: string | null,"handoff_courier_code"?: string | null,"handoff_shop_at"?: string | null,"handoff_shop_code"?: string | null,"handoff_tries"?: number,"id"?: string,"idempotency_key": string,"locale"?: string,"order_number"?: string,"partner_shop_id"?: string | null,"partner_snapshot"?: Json | null,"payment_due_at": string,"payment_method"?: string,"payment_status"?: Database["public"]['Enums']["payment_status"],"payment_verified_at"?: string | null,"payment_verified_by"?: string | null,"picked_up_at"?: string | null,"promotion_id"?: string | null,"ready_at"?: string | null,"refunded_etb"?: number,"shops_accepted_at"?: string | null,"status"?: Database["public"]['Enums']["order_status"],"subtotal_etb": number,"total_etb": number,"tracking_code_hash": string,"updated_at"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "access_token_hash"?: string,"address_line"?: string | null,"assigned_to"?: string | null,"at_shop_at"?: string | null,"bank_account_id"?: string | null,"bank_snapshot"?: NonNullable<Json>,"cancelled_at"?: string | null,"channel"?: string,"city"?: string | null,"collect_shop_id"?: string | null,"courier_assigned_at"?: string | null,"courier_commission_pct"?: number | null,"courier_id"?: string | null,"courier_search_failed_at"?: string | null,"courier_search_round"?: number,"created_at"?: string,"currency"?: string,"customer_id"?: string,"customer_name"?: string,"customer_phone"?: string,"delivered_at"?: string | null,"delivery_attempts"?: number,"delivery_code"?: string | null,"delivery_code_tries"?: number,"delivery_fail_reason"?: string | null,"delivery_failed_at"?: string | null,"delivery_fee_etb"?: number,"delivery_fee_full_etb"?: number | null,"delivery_instructions"?: string | null,"delivery_km"?: number | null,"delivery_zone_id"?: string | null,"discount_etb"?: number,"fulfillment_method"?: Database["public"]['Enums']["fulfillment_method"],"handoff_courier_at"?: string | null,"handoff_courier_code"?: string | null,"handoff_shop_at"?: string | null,"handoff_shop_code"?: string | null,"handoff_tries"?: number,"id"?: string,"idempotency_key"?: string,"locale"?: string,"order_number"?: string,"partner_shop_id"?: string | null,"partner_snapshot"?: Json | null,"payment_due_at"?: string,"payment_method"?: string,"payment_status"?: Database["public"]['Enums']["payment_status"],"payment_verified_at"?: string | null,"payment_verified_by"?: string | null,"picked_up_at"?: string | null,"promotion_id"?: string | null,"ready_at"?: string | null,"refunded_etb"?: number,"shops_accepted_at"?: string | null,"status"?: Database["public"]['Enums']["order_status"],"subtotal_etb"?: number,"total_etb"?: number,"tracking_code_hash"?: string,"updated_at"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "orders_assigned_to_fkey"
      columns: ["assigned_to"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_bank_account_id_fkey"
      columns: ["bank_account_id"]
isOneToOne: false
      referencedRelation: "bank_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_collect_shop_id_fkey"
      columns: ["collect_shop_id"]
isOneToOne: false
      referencedRelation: "partner_shops"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_courier_id_fkey"
      columns: ["courier_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_delivery_zone_id_fkey"
      columns: ["delivery_zone_id"]
isOneToOne: false
      referencedRelation: "delivery_zones"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_partner_shop_id_fkey"
      columns: ["partner_shop_id"]
isOneToOne: false
      referencedRelation: "partner_shops"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_promotion_id_fkey"
      columns: ["promotion_id"]
isOneToOne: false
      referencedRelation: "promotions"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_applications": {
                  Row: {
                    "business_name": string | null,"city": string,"created_at": string,"email": string | null,"full_name": string,"has_licence": boolean,"id": string,"kind": string,"locale": string,"message": string | null,"number": string,"phone": string,"products": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"staff_note": string | null,"status": string,"updated_at": string,"vehicle": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "business_name"?: string | null,"city": string,"created_at"?: string,"email"?: string | null,"full_name": string,"has_licence"?: boolean,"id"?: string,"kind": string,"locale"?: string,"message"?: string | null,"number"?: string,"phone": string,"products"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"staff_note"?: string | null,"status"?: string,"updated_at"?: string,"vehicle"?: string | null
                  }
                  Update: {
                    "business_name"?: string | null,"city"?: string,"created_at"?: string,"email"?: string | null,"full_name"?: string,"has_licence"?: boolean,"id"?: string,"kind"?: string,"locale"?: string,"message"?: string | null,"number"?: string,"phone"?: string,"products"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"staff_note"?: string | null,"status"?: string,"updated_at"?: string,"vehicle"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_applications_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_earnings": {
                  Row: {
                    "amount_etb": number,"created_by": string | null,"earned_at": string,"id": number,"kind": string,"order_id": string | null,"order_number": string,"payout_id": string | null,"reason": string | null,"shop_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_etb": number,"created_by"?: string | null,"earned_at"?: string,"id"?: never,"kind"?: string,"order_id"?: string | null,"order_number": string,"payout_id"?: string | null,"reason"?: string | null,"shop_id": string
                  }
                  Update: {
                    "amount_etb"?: number,"created_by"?: string | null,"earned_at"?: string,"id"?: never,"kind"?: string,"order_id"?: string | null,"order_number"?: string,"payout_id"?: string | null,"reason"?: string | null,"shop_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_earnings_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_earnings_payout_id_fkey"
      columns: ["payout_id"]
isOneToOne: false
      referencedRelation: "partner_payouts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_earnings_shop_id_fkey"
      columns: ["shop_id"]
isOneToOne: false
      referencedRelation: "partner_shops"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_payouts": {
                  Row: {
                    "amount_etb": number,"bank_snapshot": Json | null,"id": string,"note": string | null,"orders": number,"paid_at": string,"paid_by": string | null,"period_end": string | null,"reference": string | null,"shop_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_etb": number,"bank_snapshot"?: Json | null,"id"?: string,"note"?: string | null,"orders": number,"paid_at"?: string,"paid_by"?: string | null,"period_end"?: string | null,"reference"?: string | null,"shop_id": string
                  }
                  Update: {
                    "amount_etb"?: number,"bank_snapshot"?: Json | null,"id"?: string,"note"?: string | null,"orders"?: number,"paid_at"?: string,"paid_by"?: string | null,"period_end"?: string | null,"reference"?: string | null,"shop_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_payouts_shop_id_fkey"
      columns: ["shop_id"]
isOneToOne: false
      referencedRelation: "partner_shops"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_shops": {
                  Row: {
                    "address_line": string,"commission_pct": number | null,"created_at": string,"handling_fee_etb": number,"id": string,"is_active": boolean,"is_house": boolean,"is_pickup": boolean,"landmark": string | null,"lat": number | null,"lng": number | null,"location_label": string | null,"location_set_at": string | null,"location_set_by": string | null,"map_url": string | null,"name": string,"opening_hours": string | null,"phone": string,"sells": boolean,"slug": string,"updated_at": string,"zone_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line": string,"commission_pct"?: number | null,"created_at"?: string,"handling_fee_etb"?: number,"id"?: string,"is_active"?: boolean,"is_house"?: boolean,"is_pickup"?: boolean,"landmark"?: string | null,"lat"?: number | null,"lng"?: number | null,"location_label"?: string | null,"location_set_at"?: string | null,"location_set_by"?: string | null,"map_url"?: string | null,"name": string,"opening_hours"?: string | null,"phone": string,"sells"?: boolean,"slug": string,"updated_at"?: string,"zone_id"?: string | null
                  }
                  Update: {
                    "address_line"?: string,"commission_pct"?: number | null,"created_at"?: string,"handling_fee_etb"?: number,"id"?: string,"is_active"?: boolean,"is_house"?: boolean,"is_pickup"?: boolean,"landmark"?: string | null,"lat"?: number | null,"lng"?: number | null,"location_label"?: string | null,"location_set_at"?: string | null,"location_set_by"?: string | null,"map_url"?: string | null,"name"?: string,"opening_hours"?: string | null,"phone"?: string,"sells"?: boolean,"slug"?: string,"updated_at"?: string,"zone_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_shops_location_set_by_fkey"
      columns: ["location_set_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_shops_zone_id_fkey"
      columns: ["zone_id"]
isOneToOne: false
      referencedRelation: "delivery_zones"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_staff": {
                  Row: {
                    "can_manage_products": boolean,"created_at": string,"is_owner": boolean,"profile_id": string,"shop_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "can_manage_products"?: boolean,"created_at"?: string,"is_owner"?: boolean,"profile_id": string,"shop_id": string
                  }
                  Update: {
                    "can_manage_products"?: boolean,"created_at"?: string,"is_owner"?: boolean,"profile_id"?: string,"shop_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_staff_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_staff_shop_id_fkey"
      columns: ["shop_id"]
isOneToOne: false
      referencedRelation: "partner_shops"
      referencedColumns: ["id"]
    }
                  ]
                },"payee_banks": {
                  Row: {
                    "account_holder": string,"account_number": string,"bank_name": string,"party": string,"ref_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_holder": string,"account_number": string,"bank_name": string,"party": string,"ref_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "account_holder"?: string,"account_number"?: string,"bank_name"?: string,"party"?: string,"ref_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"payment_submissions": {
                  Row: {
                    "amount_expected_etb": number,"id": string,"order_id": string,"receipt_mime": string,"receipt_original_name": string | null,"receipt_path": string,"receipt_sha256": string,"receipt_size_bytes": number,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": Database["public"]['Enums']["submission_status"],"submitted_at": string,"transaction_reference": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_expected_etb": number,"id"?: string,"order_id": string,"receipt_mime": string,"receipt_original_name"?: string | null,"receipt_path": string,"receipt_sha256": string,"receipt_size_bytes": number,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["submission_status"],"submitted_at"?: string,"transaction_reference"?: string | null
                  }
                  Update: {
                    "amount_expected_etb"?: number,"id"?: string,"order_id"?: string,"receipt_mime"?: string,"receipt_original_name"?: string | null,"receipt_path"?: string,"receipt_sha256"?: string,"receipt_size_bytes"?: number,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["submission_status"],"submitted_at"?: string,"transaction_reference"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_submissions_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"payment_transactions": {
                  Row: {
                    "amount_etb": number,"created_at": string,"created_by": string | null,"currency": string,"id": string,"order_id": string,"paid_at": string | null,"provider": string,"provider_data": Json | null,"provider_reference": string | null,"resolution_note": string | null,"resolved_at": string | null,"resolved_by": string | null,"review_reason": string | null,"status": string,"test_mode": boolean,"tx_ref": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_etb": number,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"id"?: string,"order_id": string,"paid_at"?: string | null,"provider": string,"provider_data"?: Json | null,"provider_reference"?: string | null,"resolution_note"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"review_reason"?: string | null,"status"?: string,"test_mode": boolean,"tx_ref": string,"updated_at"?: string
                  }
                  Update: {
                    "amount_etb"?: number,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"id"?: string,"order_id"?: string,"paid_at"?: string | null,"provider"?: string,"provider_data"?: Json | null,"provider_reference"?: string | null,"resolution_note"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"review_reason"?: string | null,"status"?: string,"test_mode"?: boolean,"tx_ref"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_transactions_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"payment_webhook_events": {
                  Row: {
                    "body": Json | null,"event_key": string,"id": number,"outcome": string | null,"provider": string,"received_at": string,"tx_ref": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: Json | null,"event_key": string,"id"?: never,"outcome"?: string | null,"provider": string,"received_at"?: string,"tx_ref"?: string | null
                  }
                  Update: {
                    "body"?: Json | null,"event_key"?: string,"id"?: never,"outcome"?: string | null,"provider"?: string,"received_at"?: string,"tx_ref"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"privacy_acceptances": {
                  Row: {
                    "accepted_at": string,"policy_hash": string,"source": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string,"policy_hash": string,"source": string,"user_id": string
                  }
                  Update: {
                    "accepted_at"?: string,"policy_hash"?: string,"source"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"product_change_requests": {
                  Row: {
                    "changes": NonNullable<Json>,"created_at": string,"id": string,"product_id": string,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"shop_id": string,"status": string,"submitted_by": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changes"?: NonNullable<Json>,"created_at"?: string,"id"?: string,"product_id": string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"shop_id": string,"status"?: string,"submitted_by"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "changes"?: NonNullable<Json>,"created_at"?: string,"id"?: string,"product_id"?: string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"shop_id"?: string,"status"?: string,"submitted_by"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_change_requests_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_change_requests_shop_id_fkey"
      columns: ["shop_id"]
isOneToOne: false
      referencedRelation: "partner_shops"
      referencedColumns: ["id"]
    }
                  ]
                },"product_images": {
                  Row: {
                    "alt_am": string | null,"alt_en": string | null,"approved": boolean,"created_at": string,"id": string,"is_primary": boolean,"product_id": string,"sort_order": number,"storage_path": string
                  }
                  ComputedFields: never
                  Insert: {
                    "alt_am"?: string | null,"alt_en"?: string | null,"approved"?: boolean,"created_at"?: string,"id"?: string,"is_primary"?: boolean,"product_id": string,"sort_order"?: number,"storage_path": string
                  }
                  Update: {
                    "alt_am"?: string | null,"alt_en"?: string | null,"approved"?: boolean,"created_at"?: string,"id"?: string,"is_primary"?: boolean,"product_id"?: string,"sort_order"?: number,"storage_path"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_images_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"product_reviews": {
                  Row: {
                    "body": string | null,"created_at": string,"display_name": string,"id": string,"order_id": string | null,"product_id": string,"rating": number,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"created_at"?: string,"display_name": string,"id"?: string,"order_id"?: string | null,"product_id": string,"rating": number,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "body"?: string | null,"created_at"?: string,"display_name"?: string,"id"?: string,"order_id"?: string | null,"product_id"?: string,"rating"?: number,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_reviews_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_reviews_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"products": {
                  Row: {
                    "approved_at": string | null,"archived_at": string | null,"audience": string | null,"brand": string | null,"category_id": string,"created_at": string,"created_by": string | null,"description_am": string,"description_en": string,"effective_price_etb": number | null,"id": string,"is_featured": boolean,"low_stock_threshold": number,"name_am": string,"name_en": string,"price_etb": number,"rating_avg": number | null,"rating_count": number,"review_note": string | null,"review_status": string,"reviewed_by": string | null,"sale_price_etb": number | null,"shop_id": string,"sku": string,"slug": string,"status": Database["public"]['Enums']["product_status"],"stock_quantity": number,"submitted_at": string | null,"taken_down_at": string | null,"taken_down_by": string | null,"track_inventory": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_at"?: string | null,"archived_at"?: string | null,"audience"?: string | null,"brand"?: string | null,"category_id": string,"created_at"?: string,"created_by"?: string | null,"description_am"?: string,"description_en"?: string,"effective_price_etb"?: never,"id"?: string,"is_featured"?: boolean,"low_stock_threshold"?: number,"name_am": string,"name_en": string,"price_etb": number,"rating_avg"?: number | null,"rating_count"?: number,"review_note"?: string | null,"review_status"?: string,"reviewed_by"?: string | null,"sale_price_etb"?: number | null,"shop_id"?: string,"sku": string,"slug": string,"status"?: Database["public"]['Enums']["product_status"],"stock_quantity"?: number,"submitted_at"?: string | null,"taken_down_at"?: string | null,"taken_down_by"?: string | null,"track_inventory"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "approved_at"?: string | null,"archived_at"?: string | null,"audience"?: string | null,"brand"?: string | null,"category_id"?: string,"created_at"?: string,"created_by"?: string | null,"description_am"?: string,"description_en"?: string,"effective_price_etb"?: never,"id"?: string,"is_featured"?: boolean,"low_stock_threshold"?: number,"name_am"?: string,"name_en"?: string,"price_etb"?: number,"rating_avg"?: number | null,"rating_count"?: number,"review_note"?: string | null,"review_status"?: string,"reviewed_by"?: string | null,"sale_price_etb"?: number | null,"shop_id"?: string,"sku"?: string,"slug"?: string,"status"?: Database["public"]['Enums']["product_status"],"stock_quantity"?: number,"submitted_at"?: string | null,"taken_down_at"?: string | null,"taken_down_by"?: string | null,"track_inventory"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "products_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "products_shop_id_fkey"
      columns: ["shop_id"]
isOneToOne: false
      referencedRelation: "partner_shops"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "products_taken_down_by_fkey"
      columns: ["taken_down_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profile_permissions": {
                  Row: {
                    "access": string,"granted_at": string,"granted_by": string | null,"permission_key": string,"profile_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "access"?: string,"granted_at"?: string,"granted_by"?: string | null,"permission_key": string,"profile_id": string
                  }
                  Update: {
                    "access"?: string,"granted_at"?: string,"granted_by"?: string | null,"permission_key"?: string,"profile_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profile_permissions_permission_key_fkey"
      columns: ["permission_key"]
isOneToOne: false
      referencedRelation: "admin_permissions"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "profile_permissions_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"created_by": string | null,"date_of_birth": string | null,"full_name": string,"id": string,"is_active": boolean,"last_active_at": string | null,"last_auto_assigned_at": string | null,"manager_id": string | null,"on_duty": boolean,"on_duty_since": string | null,"phone": string | null,"removed_at": string | null,"removed_by": string | null,"role_id": number,"screen_locked_session": string | null,"sex": string | null,"team_id": number | null,"updated_at": string,"work_status": string | null,"work_status_since": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"date_of_birth"?: string | null,"full_name": string,"id": string,"is_active"?: boolean,"last_active_at"?: string | null,"last_auto_assigned_at"?: string | null,"manager_id"?: string | null,"on_duty"?: boolean,"on_duty_since"?: string | null,"phone"?: string | null,"removed_at"?: string | null,"removed_by"?: string | null,"role_id": number,"screen_locked_session"?: string | null,"sex"?: string | null,"team_id"?: number | null,"updated_at"?: string,"work_status"?: string | null,"work_status_since"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"date_of_birth"?: string | null,"full_name"?: string,"id"?: string,"is_active"?: boolean,"last_active_at"?: string | null,"last_auto_assigned_at"?: string | null,"manager_id"?: string | null,"on_duty"?: boolean,"on_duty_since"?: string | null,"phone"?: string | null,"removed_at"?: string | null,"removed_by"?: string | null,"role_id"?: number,"screen_locked_session"?: string | null,"sex"?: string | null,"team_id"?: number | null,"updated_at"?: string,"work_status"?: string | null,"work_status_since"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_manager_id_fkey"
      columns: ["manager_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "profiles_role_id_fkey"
      columns: ["role_id"]
isOneToOne: false
      referencedRelation: "admin_roles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "profiles_team_id_fkey"
      columns: ["team_id"]
isOneToOne: false
      referencedRelation: "staff_teams"
      referencedColumns: ["id"]
    }
                  ]
                },"promotion_customers": {
                  Row: {
                    "created_at": string,"created_by": string | null,"promotion_id": string,"used_at": string | null,"used_order_id": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"promotion_id": string,"used_at"?: string | null,"used_order_id"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"promotion_id"?: string,"used_at"?: string | null,"used_order_id"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "promotion_customers_promotion_id_fkey"
      columns: ["promotion_id"]
isOneToOne: false
      referencedRelation: "promotions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "promotion_customers_used_order_id_fkey"
      columns: ["used_order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"promotions": {
                  Row: {
                    "category_id": string | null,"code": string | null,"created_at": string,"description_am": string,"description_en": string,"discount_type": string,"discount_value": number,"ends_at": string | null,"id": string,"is_active": boolean,"max_redemptions": number | null,"min_order_etb": number,"once_per_customer": boolean,"product_id": string | null,"restricted": boolean,"review_note": string | null,"review_status": string,"reviewed_at": string | null,"reviewed_by": string | null,"revoked_at": string | null,"revoked_by": string | null,"revoked_reason": string | null,"shop_id": string | null,"show_on_homepage": boolean,"starts_at": string | null,"submitted_at": string | null,"title_am": string,"title_en": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id"?: string | null,"code"?: string | null,"created_at"?: string,"description_am"?: string,"description_en"?: string,"discount_type": string,"discount_value": number,"ends_at"?: string | null,"id"?: string,"is_active"?: boolean,"max_redemptions"?: number | null,"min_order_etb"?: number,"once_per_customer"?: boolean,"product_id"?: string | null,"restricted"?: boolean,"review_note"?: string | null,"review_status"?: string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"revoked_reason"?: string | null,"shop_id"?: string | null,"show_on_homepage"?: boolean,"starts_at"?: string | null,"submitted_at"?: string | null,"title_am": string,"title_en": string,"updated_at"?: string
                  }
                  Update: {
                    "category_id"?: string | null,"code"?: string | null,"created_at"?: string,"description_am"?: string,"description_en"?: string,"discount_type"?: string,"discount_value"?: number,"ends_at"?: string | null,"id"?: string,"is_active"?: boolean,"max_redemptions"?: number | null,"min_order_etb"?: number,"once_per_customer"?: boolean,"product_id"?: string | null,"restricted"?: boolean,"review_note"?: string | null,"review_status"?: string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"revoked_reason"?: string | null,"shop_id"?: string | null,"show_on_homepage"?: boolean,"starts_at"?: string | null,"submitted_at"?: string | null,"title_am"?: string,"title_en"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "promotions_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "promotions_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "promotions_shop_id_fkey"
      columns: ["shop_id"]
isOneToOne: false
      referencedRelation: "partner_shops"
      referencedColumns: ["id"]
    }
                  ]
                },"push_subscriptions": {
                  Row: {
                    "auth": string,"created_at": string,"endpoint": string,"id": string,"last_used_at": string | null,"locale": string,"p256dh": string,"user_agent": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth": string,"created_at"?: string,"endpoint": string,"id"?: string,"last_used_at"?: string | null,"locale"?: string,"p256dh": string,"user_agent"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "auth"?: string,"created_at"?: string,"endpoint"?: string,"id"?: string,"last_used_at"?: string | null,"locale"?: string,"p256dh"?: string,"user_agent"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"rate_limits": {
                  Row: {
                    "hits": number,"key": string,"window_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "hits"?: number,"key": string,"window_start": string
                  }
                  Update: {
                    "hits"?: number,"key"?: string,"window_start"?: string
                  }
                  Relationships: [
                    
                  ]
                },"role_permissions": {
                  Row: {
                    "access": string,"permission_key": string,"role_id": number
                  }
                  ComputedFields: never
                  Insert: {
                    "access"?: string,"permission_key": string,"role_id": number
                  }
                  Update: {
                    "access"?: string,"permission_key"?: string,"role_id"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "role_permissions_permission_key_fkey"
      columns: ["permission_key"]
isOneToOne: false
      referencedRelation: "admin_permissions"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "role_permissions_role_id_fkey"
      columns: ["role_id"]
isOneToOne: false
      referencedRelation: "admin_roles"
      referencedColumns: ["id"]
    }
                  ]
                },"security_events": {
                  Row: {
                    "created_at": string,"email": string | null,"id": number,"ip_hash": string | null,"kind": string,"metadata": NonNullable<Json>,"user_agent": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email"?: string | null,"id"?: never,"ip_hash"?: string | null,"kind": string,"metadata"?: NonNullable<Json>,"user_agent"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"email"?: string | null,"id"?: never,"ip_hash"?: string | null,"kind"?: string,"metadata"?: NonNullable<Json>,"user_agent"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"security_reviews": {
                  Row: {
                    "hidden_at": string | null,"note": string | null,"reviewed_at": string,"reviewed_by": string | null,"subject": string,"subject_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "hidden_at"?: string | null,"note"?: string | null,"reviewed_at"?: string,"reviewed_by"?: string | null,"subject": string,"subject_type": string
                  }
                  Update: {
                    "hidden_at"?: string | null,"note"?: string | null,"reviewed_at"?: string,"reviewed_by"?: string | null,"subject"?: string,"subject_type"?: string
                  }
                  Relationships: [
                    
                  ]
                },"service_changes": {
                  Row: {
                    "approval_note": string | null,"approved_at": string | null,"approved_by": string | null,"backout_plan": string,"change_type": string,"implementation_plan": string,"phase": string,"planned_end": string,"planned_start": string,"risk": string,"test_plan": string,"ticket_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approval_note"?: string | null,"approved_at"?: string | null,"approved_by"?: string | null,"backout_plan": string,"change_type": string,"implementation_plan": string,"phase"?: string,"planned_end": string,"planned_start": string,"risk": string,"test_plan": string,"ticket_id": string,"updated_at"?: string
                  }
                  Update: {
                    "approval_note"?: string | null,"approved_at"?: string | null,"approved_by"?: string | null,"backout_plan"?: string,"change_type"?: string,"implementation_plan"?: string,"phase"?: string,"planned_end"?: string,"planned_start"?: string,"risk"?: string,"test_plan"?: string,"ticket_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "service_changes_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "service_changes_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: true
      referencedRelation: "internal_tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"shop_legal": {
                  Row: {
                    "business_licence_number": string | null,"end_date": string | null,"end_reason": string | null,"licence_expiry": string | null,"licence_issued_on": string | null,"notes": string | null,"owner_address": string | null,"owner_date_of_birth": string | null,"owner_full_name": string | null,"owner_id_expiry": string | null,"owner_id_number": string | null,"owner_id_type": string | null,"owner_phone": string | null,"shop_id": string,"start_date": string | null,"tin_number": string | null,"trade_name": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "business_licence_number"?: string | null,"end_date"?: string | null,"end_reason"?: string | null,"licence_expiry"?: string | null,"licence_issued_on"?: string | null,"notes"?: string | null,"owner_address"?: string | null,"owner_date_of_birth"?: string | null,"owner_full_name"?: string | null,"owner_id_expiry"?: string | null,"owner_id_number"?: string | null,"owner_id_type"?: string | null,"owner_phone"?: string | null,"shop_id": string,"start_date"?: string | null,"tin_number"?: string | null,"trade_name"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "business_licence_number"?: string | null,"end_date"?: string | null,"end_reason"?: string | null,"licence_expiry"?: string | null,"licence_issued_on"?: string | null,"notes"?: string | null,"owner_address"?: string | null,"owner_date_of_birth"?: string | null,"owner_full_name"?: string | null,"owner_id_expiry"?: string | null,"owner_id_number"?: string | null,"owner_id_type"?: string | null,"owner_phone"?: string | null,"shop_id"?: string,"start_date"?: string | null,"tin_number"?: string | null,"trade_name"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "shop_legal_shop_id_fkey"
      columns: ["shop_id"]
isOneToOne: true
      referencedRelation: "partner_shops"
      referencedColumns: ["id"]
    }
                  ]
                },"site_ads": {
                  Row: {
                    "created_at": string,"created_by": string | null,"ends_at": string | null,"id": string,"is_active": boolean,"kind": string,"link_href": string | null,"media_path": string,"sort_order": number,"starts_at": string | null,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"ends_at"?: string | null,"id"?: string,"is_active"?: boolean,"kind": string,"link_href"?: string | null,"media_path": string,"sort_order"?: number,"starts_at"?: string | null,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"ends_at"?: string | null,"id"?: string,"is_active"?: boolean,"kind"?: string,"link_href"?: string | null,"media_path"?: string,"sort_order"?: number,"starts_at"?: string | null,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"sms_codes": {
                  Row: {
                    "attempts": number,"channel": string,"code_hash": string,"created_at": string,"email": string | null,"expires_at": string,"id": string,"ip_hash": string | null,"phone": string | null,"purpose": string,"secret_hash": string,"user_id": string | null,"verified_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"channel"?: string,"code_hash": string,"created_at"?: string,"email"?: string | null,"expires_at": string,"id"?: string,"ip_hash"?: string | null,"phone"?: string | null,"purpose": string,"secret_hash": string,"user_id"?: string | null,"verified_at"?: string | null
                  }
                  Update: {
                    "attempts"?: number,"channel"?: string,"code_hash"?: string,"created_at"?: string,"email"?: string | null,"expires_at"?: string,"id"?: string,"ip_hash"?: string | null,"phone"?: string | null,"purpose"?: string,"secret_hash"?: string,"user_id"?: string | null,"verified_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"sms_settings": {
                  Row: {
                    "auto_approve": boolean,"daily_limit": number,"enabled": boolean,"id": boolean,"on_signup": boolean,"provider": string,"signin_mode": string,"test_mode": boolean,"test_phones": (string)[],"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "auto_approve"?: boolean,"daily_limit"?: number,"enabled"?: boolean,"id"?: boolean,"on_signup"?: boolean,"provider"?: string,"signin_mode"?: string,"test_mode"?: boolean,"test_phones"?: (string)[],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "auto_approve"?: boolean,"daily_limit"?: number,"enabled"?: boolean,"id"?: boolean,"on_signup"?: boolean,"provider"?: string,"signin_mode"?: string,"test_mode"?: boolean,"test_phones"?: (string)[],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"staff_hr": {
                  Row: {
                    "address": string | null,"city": string | null,"date_of_birth": string | null,"emergency_name": string | null,"emergency_phone": string | null,"end_date": string | null,"end_reason": string | null,"fayda_expiry": string | null,"fayda_number": string | null,"job_title": string | null,"nationality": string | null,"notes": string | null,"passport_expiry": string | null,"passport_number": string | null,"profile_id": string,"start_date": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"city"?: string | null,"date_of_birth"?: string | null,"emergency_name"?: string | null,"emergency_phone"?: string | null,"end_date"?: string | null,"end_reason"?: string | null,"fayda_expiry"?: string | null,"fayda_number"?: string | null,"job_title"?: string | null,"nationality"?: string | null,"notes"?: string | null,"passport_expiry"?: string | null,"passport_number"?: string | null,"profile_id": string,"start_date"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "address"?: string | null,"city"?: string | null,"date_of_birth"?: string | null,"emergency_name"?: string | null,"emergency_phone"?: string | null,"end_date"?: string | null,"end_reason"?: string | null,"fayda_expiry"?: string | null,"fayda_number"?: string | null,"job_title"?: string | null,"nationality"?: string | null,"notes"?: string | null,"passport_expiry"?: string | null,"passport_number"?: string | null,"profile_id"?: string,"start_date"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_hr_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"staff_teams": {
                  Row: {
                    "created_at": string,"description": string | null,"id": number,"is_builtin": boolean,"key": string | null,"name": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"id"?: never,"is_builtin"?: boolean,"key"?: string | null,"name": string,"sort_order"?: number
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"id"?: never,"is_builtin"?: boolean,"key"?: string | null,"name"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"staff_work_log": {
                  Row: {
                    "ended_at": string | null,"id": number,"profile_id": string,"set_by": string,"started_at": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ended_at"?: string | null,"id"?: never,"profile_id": string,"set_by"?: string,"started_at"?: string,"status": string
                  }
                  Update: {
                    "ended_at"?: string | null,"id"?: never,"profile_id"?: string,"set_by"?: string,"started_at"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_work_log_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_alerts": {
                  Row: {
                    "created_at": string,"id": string,"notified_at": string | null,"product_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"notified_at"?: string | null,"product_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"notified_at"?: string | null,"product_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_alerts_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"support_ticket_messages": {
                  Row: {
                    "author_id": string | null,"body": string,"created_at": string,"from_staff": boolean,"id": number,"image_path": string | null,"internal": boolean,"ticket_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string | null,"body": string,"created_at"?: string,"from_staff"?: boolean,"id"?: never,"image_path"?: string | null,"internal"?: boolean,"ticket_id": string
                  }
                  Update: {
                    "author_id"?: string | null,"body"?: string,"created_at"?: string,"from_staff"?: boolean,"id"?: never,"image_path"?: string | null,"internal"?: boolean,"ticket_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_ticket_messages_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "support_tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"support_tickets": {
                  Row: {
                    "about_profile": string | null,"about_shop": string | null,"assigned_at": string | null,"assigned_by": string | null,"assigned_to": string | null,"category": string,"closed_at": string | null,"created_at": string,"details": string,"id": string,"impact": string,"last_message_at": string,"legacy_number": string | null,"level": number,"level_changed_at": string | null,"order_id": string | null,"order_number": string | null,"priority": number,"priority_set_by": string | null,"rated_at": string | null,"rating": number | null,"rating_comment": string | null,"record_type": string,"related_number": string | null,"reminders_sent": number,"request_kind": string | null,"request_status": string | null,"resolution_code": string | null,"resolution_notes": string | null,"resolved_at": string | null,"resolved_by": string | null,"shop_id": string | null,"source": string,"status": string,"subject": string,"ticket_number": string,"updated_at": string,"user_id": string | null,"visitor_contact": string | null,"visitor_name": string | null,"waiting_since": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "about_profile"?: string | null,"about_shop"?: string | null,"assigned_at"?: string | null,"assigned_by"?: string | null,"assigned_to"?: string | null,"category": string,"closed_at"?: string | null,"created_at"?: string,"details": string,"id"?: string,"impact"?: string,"last_message_at"?: string,"legacy_number"?: string | null,"level"?: number,"level_changed_at"?: string | null,"order_id"?: string | null,"order_number"?: string | null,"priority"?: number,"priority_set_by"?: string | null,"rated_at"?: string | null,"rating"?: number | null,"rating_comment"?: string | null,"record_type"?: string,"related_number"?: string | null,"reminders_sent"?: number,"request_kind"?: string | null,"request_status"?: string | null,"resolution_code"?: string | null,"resolution_notes"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"shop_id"?: string | null,"source"?: string,"status"?: string,"subject": string,"ticket_number": string,"updated_at"?: string,"user_id"?: string | null,"visitor_contact"?: string | null,"visitor_name"?: string | null,"waiting_since"?: string | null
                  }
                  Update: {
                    "about_profile"?: string | null,"about_shop"?: string | null,"assigned_at"?: string | null,"assigned_by"?: string | null,"assigned_to"?: string | null,"category"?: string,"closed_at"?: string | null,"created_at"?: string,"details"?: string,"id"?: string,"impact"?: string,"last_message_at"?: string,"legacy_number"?: string | null,"level"?: number,"level_changed_at"?: string | null,"order_id"?: string | null,"order_number"?: string | null,"priority"?: number,"priority_set_by"?: string | null,"rated_at"?: string | null,"rating"?: number | null,"rating_comment"?: string | null,"record_type"?: string,"related_number"?: string | null,"reminders_sent"?: number,"request_kind"?: string | null,"request_status"?: string | null,"resolution_code"?: string | null,"resolution_notes"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"shop_id"?: string | null,"source"?: string,"status"?: string,"subject"?: string,"ticket_number"?: string,"updated_at"?: string,"user_id"?: string | null,"visitor_contact"?: string | null,"visitor_name"?: string | null,"waiting_since"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_tickets_about_profile_fkey"
      columns: ["about_profile"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_about_shop_fkey"
      columns: ["about_shop"]
isOneToOne: false
      referencedRelation: "partner_shops"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_assigned_to_fkey"
      columns: ["assigned_to"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_resolved_by_fkey"
      columns: ["resolved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_shop_id_fkey"
      columns: ["shop_id"]
isOneToOne: false
      referencedRelation: "partner_shops"
      referencedColumns: ["id"]
    }
                  ]
                },"terms_acceptances": {
                  Row: {
                    "accepted_at": string,"app": string,"user_id": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string,"app": string,"user_id": string,"version": number
                  }
                  Update: {
                    "accepted_at"?: string,"app"?: string,"user_id"?: string,"version"?: number
                  }
                  Relationships: [
                    
                  ]
                },"timesheet_adjustments": {
                  Row: {
                    "created_at": string,"day": string,"id": number,"minutes": number,"profile_id": string,"reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"day": string,"id"?: never,"minutes": number,"profile_id": string,"reason": string
                  }
                  Update: {
                    "created_at"?: string,"day"?: string,"id"?: never,"minutes"?: number,"profile_id"?: string,"reason"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "timesheet_adjustments_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"timesheets": {
                  Row: {
                    "adjust_minutes": number | null,"break_minutes": number | null,"decided_at": string | null,"decided_by": string | null,"decision_note": string | null,"id": number,"note": string | null,"profile_id": string,"status": string,"submitted_at": string | null,"updated_at": string,"week_start": string,"worked_minutes": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "adjust_minutes"?: number | null,"break_minutes"?: number | null,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"id"?: never,"note"?: string | null,"profile_id": string,"status"?: string,"submitted_at"?: string | null,"updated_at"?: string,"week_start": string,"worked_minutes"?: number | null
                  }
                  Update: {
                    "adjust_minutes"?: number | null,"break_minutes"?: number | null,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"id"?: never,"note"?: string | null,"profile_id"?: string,"status"?: string,"submitted_at"?: string | null,"updated_at"?: string,"week_start"?: string,"worked_minutes"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "timesheets_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "timesheets_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"upload_scans": {
                  Row: {
                    "created_at": string,"duration_ms": number | null,"file_type": string,"findings": string | null,"id": number,"member_id": string | null,"ref": string | null,"result": string,"scanner": string,"sha256": string,"size_bytes": number,"source": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"duration_ms"?: number | null,"file_type": string,"findings"?: string | null,"id"?: never,"member_id"?: string | null,"ref"?: string | null,"result": string,"scanner"?: string,"sha256": string,"size_bytes": number,"source": string,"user_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"duration_ms"?: number | null,"file_type"?: string,"findings"?: string | null,"id"?: never,"member_id"?: string | null,"ref"?: string | null,"result"?: string,"scanner"?: string,"sha256"?: string,"size_bytes"?: number,"source"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"vehicles": {
                  Row: {
                    "assigned_to": string | null,"chassis_number": string | null,"colour": string | null,"created_at": string,"engine_number": string | null,"id": string,"inspection_expiry": string | null,"insurance_company": string | null,"insurance_expiry": string | null,"insurance_policy": string | null,"kind": string,"libre_number": string | null,"make": string | null,"model": string | null,"notes": string | null,"owner": string,"plate_number": string | null,"status": string,"updated_at": string,"year": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to"?: string | null,"chassis_number"?: string | null,"colour"?: string | null,"created_at"?: string,"engine_number"?: string | null,"id"?: string,"inspection_expiry"?: string | null,"insurance_company"?: string | null,"insurance_expiry"?: string | null,"insurance_policy"?: string | null,"kind": string,"libre_number"?: string | null,"make"?: string | null,"model"?: string | null,"notes"?: string | null,"owner"?: string,"plate_number"?: string | null,"status"?: string,"updated_at"?: string,"year"?: number | null
                  }
                  Update: {
                    "assigned_to"?: string | null,"chassis_number"?: string | null,"colour"?: string | null,"created_at"?: string,"engine_number"?: string | null,"id"?: string,"inspection_expiry"?: string | null,"insurance_company"?: string | null,"insurance_expiry"?: string | null,"insurance_policy"?: string | null,"kind"?: string,"libre_number"?: string | null,"make"?: string | null,"model"?: string | null,"notes"?: string | null,"owner"?: string,"plate_number"?: string | null,"status"?: string,"updated_at"?: string,"year"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "vehicles_assigned_to_fkey"
      columns: ["assigned_to"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"wallet_ledger": {
                  Row: {
                    "amount_etb": number,"balance_after_etb": number,"created_at": string,"created_by": string | null,"id": number,"kind": string,"note": string | null,"order_id": string | null,"topup_id": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_etb": number,"balance_after_etb": number,"created_at"?: string,"created_by"?: string | null,"id"?: never,"kind": string,"note"?: string | null,"order_id"?: string | null,"topup_id"?: string | null,"user_id": string
                  }
                  Update: {
                    "amount_etb"?: number,"balance_after_etb"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: never,"kind"?: string,"note"?: string | null,"order_id"?: string | null,"topup_id"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "wallet_ledger_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "wallet_ledger_topup_id_fkey"
      columns: ["topup_id"]
isOneToOne: false
      referencedRelation: "wallet_topups"
      referencedColumns: ["id"]
    }
                  ]
                },"wallet_topups": {
                  Row: {
                    "amount_etb": number,"bank_snapshot": Json | null,"created_at": string,"id": string,"receipt_mime": string,"receipt_path": string,"receipt_sha256": string,"receipt_size_bytes": number,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": string,"topup_number": string,"transaction_reference": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_etb": number,"bank_snapshot"?: Json | null,"created_at"?: string,"id"?: string,"receipt_mime": string,"receipt_path": string,"receipt_sha256": string,"receipt_size_bytes": number,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: string,"topup_number"?: string,"transaction_reference"?: string | null,"user_id": string
                  }
                  Update: {
                    "amount_etb"?: number,"bank_snapshot"?: Json | null,"created_at"?: string,"id"?: string,"receipt_mime"?: string,"receipt_path"?: string,"receipt_sha256"?: string,"receipt_size_bytes"?: number,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: string,"topup_number"?: string,"transaction_reference"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"website_settings": {
                  Row: {
                    "is_public": boolean,"key": string,"updated_at": string,"updated_by": string | null,"value": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "is_public"?: boolean,"key": string,"updated_at"?: string,"updated_by"?: string | null,"value": NonNullable<Json>
                  }
                  Update: {
                    "is_public"?: boolean,"key"?: string,"updated_at"?: string,"updated_by"?: string | null,"value"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_privacy":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"accept_terms":
{ Args: { "p_app": string,"p_version": number }; Returns: undefined
                           },
"account_self_delete":
{ Args: { "p_user_id": string }; Returns: Json
                           },
"account_unlock_after_reset":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"admin_account_export":
{ Args: { "p_member"?: string,"p_shop"?: string }; Returns: Json
                           },
"admin_activity_by_category":
{ Args: { "p_before_id"?: number,"p_category"?: string,"p_from"?: string,"p_limit"?: number,"p_search"?: string,"p_to"?: string }; Returns: {
              "action": string,"actor_id": string,"actor_member_id": string,"actor_name": string,"actor_role": string,"after_data": Json,"before_data": Json,"category": string,"created_at": string,"entity_id": string,"entity_label": string,"entity_type": string,"id": number,"metadata": Json,"subject_member_id": string
            }[]
                           },
"admin_activity_categories":
{ Args: { "p_days"?: number }; Returns: {
              "category": string,"last_at": string,"total": number
            }[]
                           },
"admin_activity_export":
{ Args: { "p_entity_type"?: string,"p_from": string,"p_to": string }; Returns: {
              "action": string,"actor_member_id": string,"actor_name": string,"actor_role": string,"after_data": Json,"before_data": Json,"created_at": string,"entity_id": string,"entity_label": string,"entity_type": string,"id": number,"metadata": Json,"subject_member_id": string
            }[]
                           },
"admin_activity_log":
{ Args: { "p_before_id"?: number,"p_entity_type"?: string,"p_limit"?: number,"p_search"?: string }; Returns: {
              "action": string,"actor_id": string,"actor_name": string,"actor_role": string,"after_data": Json,"before_data": Json,"created_at": string,"entity_id": string,"entity_label": string,"entity_type": string,"id": number,"metadata": Json
            }[]
                           },
"admin_add_document":
{ Args: { "p": Json }; Returns: string
                           },
"admin_adjust_earning":
{ Args: { "p_amount": number,"p_id": string,"p_order_number"?: string,"p_party": string,"p_reason": string }; Returns: undefined
                           },
"admin_adjust_stock":
{ Args: { "p_change": number,"p_note"?: string,"p_product_id": string,"p_reason": Database["public"]['Enums']["inventory_reason"] }; Returns: number
                           },
"admin_adjust_wallet":
{ Args: { "p_amount": number,"p_reason": string,"p_user_id": string }; Returns: Json
                           },
"admin_agent_ticket_check":
{ Args: { "p_ticket_id": string }; Returns: Json
                           },
"admin_analytics":
{ Args: { "p_bucket"?: string,"p_from": string,"p_to": string }; Returns: Json
                           },
"admin_app_installs":
{ Args: Record<PropertyKey, never>; Returns: {
              "device_id": string,"email": string,"first_seen": string,"full_name": string,"is_staff": boolean,"last_seen": string,"member_id": string,"opens": number,"platform": string,"user_id": string
            }[]
                           },
"admin_app_user":
{ Args: { "p_user_id": string }; Returns: Json
                           },
"admin_app_user_adjust_earning":
{ Args: { "p_amount": number,"p_reason": string,"p_user_id": string }; Returns: undefined
                           },
"admin_app_user_counts":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_app_user_delete":
{ Args: { "p_user_id": string }; Returns: string
                           },
"admin_app_user_guard":
{ Args: { "p_action": string,"p_user_id": string }; Returns: string
                           },
"admin_app_user_mark_read":
{ Args: { "p_user_id": string }; Returns: number
                           },
"admin_app_user_remove_device":
{ Args: { "p_device_id"?: string,"p_user_id": string }; Returns: number
                           },
"admin_app_user_set_active":
{ Args: { "p_active": boolean,"p_reason"?: string,"p_user_id": string }; Returns: undefined
                           },
"admin_app_user_set_cities":
{ Args: { "p_user_id": string,"p_zone_ids": (string)[] }; Returns: undefined
                           },
"admin_app_users":
{ Args: { "p_kind": string,"p_limit"?: number,"p_offset"?: number,"p_search"?: string }; Returns: {
              "created_at": string,"email": string,"full_name": string,"id": string,"info": string,"is_active": boolean,"last_sign_in_at": string,"member_id": string,"phone": string,"total": number
            }[]
                           },
"admin_approve_customer":
{ Args: { "p_user_id": string }; Returns: undefined
                           },
"admin_archive_past_receipts":
{ Args: { "p_from": string,"p_to": string }; Returns: number
                           },
"admin_assign_courier":
{ Args: { "p_courier": string,"p_order_id": string }; Returns: undefined
                           },
"admin_assign_order":
{ Args: { "p_assignee": string,"p_order_id": string }; Returns: undefined
                           },
"admin_assign_promotion":
{ Args: { "p_emails": (string)[],"p_note"?: string,"p_notify"?: boolean,"p_promotion_id": string }; Returns: Json
                           },
"admin_assign_vehicle":
{ Args: { "p_courier": string,"p_new_bicycle"?: boolean,"p_vehicle"?: string }; Returns: string
                           },
"admin_auto_assign_courier":
{ Args: { "p_order_id": string }; Returns: string
                           },
"admin_bill_shop_month":
{ Args: { "p_month": string,"p_shop": string }; Returns: number
                           },
"admin_billing":
{ Args: { "p_month"?: string }; Returns: Json
                           },
"admin_block_email":
{ Args: { "p_email": string,"p_reason": string }; Returns: Json
                           },
"admin_blocked_emails":
{ Args: Record<PropertyKey, never>; Returns: {
              "blocked_by": string,"created_at": string,"email": string,"has_account": boolean,"reason": string
            }[]
                           },
"admin_clear_audit_logs":
{ Args: { "p_before": string }; Returns: number
                           },
"admin_clear_audit_range":
{ Args: { "p_from": string,"p_to": string }; Returns: number
                           },
"admin_clear_notifications":
{ Args: { "p_from": string,"p_to": string }; Returns: number
                           },
"admin_clear_reviewed_list":
{ Args: { "p_subject"?: string,"p_type"?: string }; Returns: number
                           },
"admin_clear_tickets":
{ Args: { "p_from": string,"p_to": string }; Returns: number
                           },
"admin_courier_locations":
{ Args: Record<PropertyKey, never>; Returns: {
              "accuracy_m": number,"active": number,"courier_id": string,"fresh": boolean,"full_name": string,"idle_since": string,"lat": number,"lng": number,"located_at": string,"member_id": string
            }[]
                           },
"admin_courier_orders":
{ Args: { "p_courier"?: string,"p_from": string,"p_to": string }; Returns: {
              "assigned_at": string,"city": string,"courier_earned_etb": number,"courier_name": string,"courier_user_id": string,"delivered_at": string,"delivery_attempts": number,"delivery_fee_etb": number,"delivery_fee_full_etb": number,"fail_reason": string,"order_number": string,"order_total_etb": number,"paid_out_at": string,"picked_up_at": string,"status": string
            }[]
                           },
"admin_courier_routes":
{ Args: Record<PropertyKey, never>; Returns: {
              "courier_id": string,"distance_km": number,"order_id": string,"order_number": string,"part_status": string,"shop_id": string,"shop_lat": number,"shop_lng": number,"shop_name": string
            }[]
                           },
"admin_couriers":
{ Args: Record<PropertyKey, never>; Returns: {
              "active_deliveries": number,"cities": string,"declined_month": number,"delivered_month": number,"delivered_total": number,"email": string,"failed_month": number,"full_name": string,"id": string,"insurance_company": string,"insurance_expiry": string,"insurance_policy": string,"is_active": boolean,"last_delivered_at": string,"licence_expiry": string,"licence_number": string,"member_id": string,"on_duty": boolean,"on_duty_since": string,"phone": string,"plate_number": string,"unpaid_etb": number,"vehicle": string,"vehicle_make": string,"vehicle_model": string,"zone_ids": (string)[]
            }[]
                           },
"admin_create_instore_sale":
{ Args: { "p_customer_name"?: string,"p_customer_phone"?: string,"p_discount_etb"?: number,"p_idempotency_key"?: string,"p_items": Json,"p_note"?: string,"p_payment_method": string }; Returns: Json
                           },
"admin_create_metrics_token":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"admin_create_personal_code":
{ Args: { "p_days"?: number,"p_discount_type": string,"p_min_order"?: number,"p_note"?: string,"p_notify"?: boolean,"p_user_id": string,"p_value": number }; Returns: Json
                           },
"admin_create_staff_profile":
{ Args: { "p_full_name": string,"p_role_key": string,"p_user_id": string }; Returns: undefined
                           },
"admin_customer_accounts":
{ Args: { "p_limit"?: number,"p_search"?: string,"p_user_id"?: string }; Returns: {
              "created_at": string,"deactivated_at": string,"deactivated_by_name": string,"deactivation_reason": string,"email": string,"email_confirmed_at": string,"full_name": string,"id": string,"is_staff": boolean,"last_order_at": string,"last_sign_in_at": string,"member_id": string,"order_count": number,"phone": string
            }[]
                           },
"admin_customer_activity":
{ Args: { "p_limit"?: number,"p_user_id": string }; Returns: {
              "action": string,"actor_name": string,"at": string,"details": Json,"kind": string,"reference": string
            }[]
                           },
"admin_customer_identity":
{ Args: { "p_user_id": string }; Returns: Json
                           },
"admin_dashboard_stats":
{ Args: { "p_days"?: number }; Returns: Json
                           },
"admin_data_export":
{ Args: { "p_area": string,"p_limit"?: number,"p_offset"?: number }; Returns: Json[]
                           },
"admin_data_export_areas":
{ Args: Record<PropertyKey, never>; Returns: (string)[]
                           },
"admin_decide_ticket":
{ Args: { "p_approve": boolean,"p_note"?: string,"p_ticket": string }; Returns: undefined
                           },
"admin_delete_application":
{ Args: { "p_id": string }; Returns: undefined
                           },
"admin_delete_document":
{ Args: { "p_id": string }; Returns: string
                           },
"admin_delete_kpi_target":
{ Args: { "p_id": string }; Returns: undefined
                           },
"admin_delete_promotion":
{ Args: { "p_promotion_id": string }; Returns: undefined
                           },
"admin_delete_role":
{ Args: { "p_role_id": number }; Returns: undefined
                           },
"admin_delete_team":
{ Args: { "p_id": number }; Returns: undefined
                           },
"admin_delivery_monitor":
{ Args: { "p_events"?: number }; Returns: Json
                           },
"admin_delivery_pricing":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_discard_terms_draft":
{ Args: { "p_app": string }; Returns: undefined
                           },
"admin_dispatch_orders":
{ Args: Record<PropertyKey, never>; Returns: {
              "address_line": string,"city": string,"courier_id": string,"courier_pay_etb": number,"delivery_attempts": number,"delivery_fee_etb": number,"fail_reason": string,"items": number,"order_id": string,"order_number": string,"paid_at": string,"partner_shop": string,"status": string,"total_etb": number,"zone_id": string
            }[]
                           },
"admin_duty_board":
{ Args: Record<PropertyKey, never>; Returns: {
              "cities": string,"full_name": string,"id": string,"is_courier": boolean,"on_duty": boolean,"on_duty_since": string,"open_orders": number,"open_tickets": number,"role_key": string,"role_name": string,"team": string,"user_id": string
            }[]
                           },
"admin_expiring":
{ Args: { "p_days"?: number }; Returns: {
              "expires_on": string,"item": string,"kind": string,"label": string,"ref_id": string,"who": string
            }[]
                           },
"admin_feature_export":
{ Args: { "p_from"?: string,"p_kind": string,"p_to"?: string }; Returns: Json[]
                           },
"admin_fikir_activity":
{ Args: { "p_app": string,"p_days"?: number }; Returns: Json
                           },
"admin_finance_overview":
{ Args: { "p_period_end"?: string }; Returns: Json
                           },
"admin_finance_pay":
{ Args: { "p_amount": number,"p_id": string,"p_note"?: string,"p_party": string,"p_period_end": string,"p_reference": string }; Returns: Json
                           },
"admin_finance_payouts":
{ Args: { "p_from": string,"p_to": string }; Returns: Json
                           },
"admin_finance_set_bank":
{ Args: { "p_account_holder": string,"p_account_number": string,"p_bank_name": string,"p_id": string,"p_party": string }; Returns: undefined
                           },
"admin_find_user":
{ Args: { "p_member_id": string }; Returns: {
              "is_staff": boolean,"member_id": string,"user_id": string
            }[]
                           },
"admin_identity_check":
{ Args: { "p_id": string }; Returns: Json
                           },
"admin_identity_checks":
{ Args: { "p_limit"?: number,"p_search"?: string,"p_tab"?: string }; Returns: Json
                           },
"admin_identity_of":
{ Args: { "p_user": string }; Returns: Json
                           },
"admin_internal_ticket_set_priority":
{ Args: { "p_priority": number,"p_ticket_id": string }; Returns: undefined
                           },
"admin_is_staff_account":
{ Args: { "p_user_id": string }; Returns: boolean
                           },
"admin_last_sign_ins":
{ Args: { "p_before"?: string,"p_from"?: string,"p_search"?: string,"p_to"?: string }; Returns: {
              "created_at": string,"email": string,"full_name": string,"is_staff": boolean,"last_sign_in_at": string,"member_id": string,"role_name": string,"signed_in_now": boolean,"user_id": string
            }[]
                           },
"admin_lock_staff":
{ Args: { "p_lock": boolean,"p_user": string }; Returns: undefined
                           },
"admin_locked_accounts":
{ Args: Record<PropertyKey, never>; Returns: {
              "account": string,"email": string,"failures": number,"full_name": string,"last_failed_at": string,"last_where": string,"locked_at": string,"locked_until": string,"member_id": string,"user_id": string
            }[]
                           },
"admin_log_customer_action":
{ Args: { "p_action": string,"p_metadata"?: Json,"p_user_id": string }; Returns: undefined
                           },
"admin_log_export":
{ Args: { "p_kind": string,"p_metadata"?: Json }; Returns: undefined
                           },
"admin_log_mfa_reset":
{ Args: { "p_user_id": string }; Returns: undefined
                           },
"admin_low_stock_count":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"admin_mark_ready":
{ Args: { "p_courier"?: string,"p_order_id": string }; Returns: undefined
                           },
"admin_mark_security_reviewed":
{ Args: { "p_note"?: string,"p_subjects": (string)[],"p_type": string }; Returns: number
                           },
"admin_moderate_review":
{ Args: { "p_decision": string,"p_note"?: string,"p_review_id": string }; Returns: undefined
                           },
"admin_monitoring_start":
{ Args: { "p_url": string }; Returns: undefined
                           },
"admin_monitoring_status":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_monitoring_stop":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"admin_notifications":
{ Args: { "p_limit"?: number }; Returns: {
              "attempts": number,"channel": string,"created_at": string,"event_type": string,"id": number,"last_error": string,"max_attempts": number,"next_attempt_at": string,"reference": string,"sent_at": string,"status": Database["public"]['Enums']["notification_status"]
            }[]
                           },
"admin_notifications_export":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "attempts": number,"channel": string,"created_at": string,"event_type": string,"id": number,"last_error": string,"recipient": string,"reference": string,"sent_at": string,"status": string
            }[]
                           },
"admin_notifications_search":
{ Args: { "p_from"?: string,"p_limit"?: number,"p_search"?: string,"p_to"?: string }; Returns: {
              "attempts": number,"channel": string,"created_at": string,"event_type": string,"id": number,"last_error": string,"max_attempts": number,"next_attempt_at": string,"reference": string,"sent_at": string,"status": Database["public"]['Enums']["notification_status"]
            }[]
                           },
"admin_operations_test":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"admin_order_feedback":
{ Args: { "p_limit"?: number,"p_rating"?: number }; Returns: {
              "comment": string,"created_at": string,"customer_email": string,"customer_name": string,"order_id": string,"order_number": string,"order_total_etb": number,"rating": number,"shops": string,"updated_at": string
            }[]
                           },
"admin_order_offers":
{ Args: { "p_order": string }; Returns: Json
                           },
"admin_order_parts":
{ Args: { "p_order": string }; Returns: Json
                           },
"admin_part_accept":
{ Args: { "p_part": string }; Returns: undefined
                           },
"admin_partner_orders":
{ Args: { "p_from": string,"p_shop"?: string,"p_to": string }; Returns: {
              "at_shop_at": string,"city": string,"collected_at": string,"courier_user_id": string,"delivery_fee_etb": number,"delivery_fee_full_etb": number,"order_number": string,"order_total_etb": number,"paid_at": string,"paid_out_at": string,"picked_up_at": string,"shop": string,"shop_earned_etb": number,"status": string
            }[]
                           },
"admin_partner_shops":
{ Args: Record<PropertyKey, never>; Returns: {
              "address_line": string,"at_shop": number,"city": string,"collected_month": number,"handling_fee_etb": number,"id": string,"incoming": number,"is_active": boolean,"landmark": string,"last_collected_at": string,"map_url": string,"name": string,"opening_hours": string,"phone": string,"staff": string,"staff_count": number,"unpaid_etb": number,"zone_id": string
            }[]
                           },
"admin_partner_staff":
{ Args: Record<PropertyKey, never>; Returns: {
              "can_manage_products": boolean,"email": string,"full_name": string,"id": string,"is_active": boolean,"is_owner": boolean,"member_id": string,"shop": string,"shop_id": string
            }[]
                           },
"admin_payments_export":
{ Args: { "p_from": string,"p_status"?: string,"p_to": string }; Returns: {
              "account_number": string,"amount_expected_etb": number,"bank_name": string,"customer_email": string,"customer_name": string,"customer_phone": string,"id": string,"order_number": string,"order_status": string,"order_total_etb": number,"payment_method": string,"receipt_original_name": string,"receipt_sha256": string,"receipt_used_elsewhere": number,"reference_used_elsewhere": number,"review_note": string,"reviewed_at": string,"reviewed_by_name": string,"status": string,"submitted_at": string,"transaction_reference": string
            }[]
                           },
"admin_pending_customers":
{ Args: Record<PropertyKey, never>; Returns: {
              "created_at": string,"date_of_birth": string,"default_address": string,"email": string,"email_confirmed": boolean,"full_name": string,"id": string,"last_sign_in_at": string,"member_id": string,"phone": string,"sex": string
            }[]
                           },
"admin_permission_holders":
{ Args: Record<PropertyKey, never>; Returns: {
              "full_name": string,"member_id": string,"permission_key": string,"profile_id": string,"via": string
            }[]
                           },
"admin_phone_verified":
{ Args: { "p_ids": (string)[] }; Returns: string[]
                           },
"admin_prepare_customer_delete":
{ Args: { "p_user_id": string }; Returns: Json
                           },
"admin_priority_rules":
{ Args: Record<PropertyKey, never>; Returns: {
              "category": string,"impact": string,"priority": number,"scope": string
            }[]
                           },
"admin_privacy_accepted":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"admin_product_approval_count":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"admin_product_approvals":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_product_reviews":
{ Args: { "p_limit"?: number,"p_status"?: string }; Returns: {
              "body": string,"created_at": string,"customer_email": string,"display_name": string,"id": string,"order_id": string,"order_number": string,"product_id": string,"product_name": string,"product_slug": string,"rating": number,"review_note": string,"reviewed_at": string,"reviewed_by_name": string,"status": string,"updated_at": string
            }[]
                           },
"admin_promotion_customers":
{ Args: { "p_promotion_id"?: string,"p_user_id"?: string }; Returns: {
              "assigned_at": string,"code": string,"email": string,"full_name": string,"member_id": string,"promotion_id": string,"reserved": boolean,"revoked": boolean,"title_en": string,"used": boolean,"used_at": string,"used_order_number": string,"user_id": string
            }[]
                           },
"admin_promotion_uses":
{ Args: { "p_from": string,"p_limit"?: number,"p_to": string }; Returns: {
              "audience": string,"code": string,"delivery_fee_etb": number,"discount_etb": number,"discount_rule": string,"items": string,"member_id": string,"order_number": string,"order_status": string,"ordered_at": string,"original_total_etb": number,"paid_at": string,"payment_method": string,"promotion": string,"promotion_status": string,"subtotal_etb": number,"total_etb": number
            }[]
                           },
"admin_publish_terms":
{ Args: { "p_app": string,"p_body_am": string,"p_body_en": string,"p_new_version": boolean,"p_title_am": string,"p_title_en": string }; Returns: number
                           },
"admin_queue_group_test":
{ Args: { "p_group": string }; Returns: undefined
                           },
"admin_queue_member_set":
{ Args: { "p_level": number,"p_member": boolean,"p_profile": string }; Returns: undefined
                           },
"admin_queue_members":
{ Args: Record<PropertyKey, never>; Returns: {
              "allowed": (number)[],"available": boolean,"available_since": string,"full_name": string,"last_ticket_at": string,"levels": (number)[],"on_duty": boolean,"open_tickets": number,"profile_id": string,"role_name": string,"user_id": string
            }[]
                           },
"admin_queue_security_test":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"admin_queue_test_notification":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"admin_receipt_archive_status":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_refund_order":
{ Args: { "p_amount": number,"p_method": string,"p_order_id": string,"p_reason": string,"p_reason_kind": string,"p_reference"?: string,"p_shop_amount"?: number,"p_shop_part"?: string }; Returns: Json
                           },
"admin_refunds":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "amount_etb": number,"by_user_id": string,"customer_user_id": string,"method": string,"order_id": string,"order_number": string,"order_total_etb": number,"reason": string,"reason_kind": string,"reference": string,"refunded_at": string
            }[]
                           },
"admin_reject_customer":
{ Args: { "p_reason": string,"p_user_id": string }; Returns: Json
                           },
"admin_remove_metrics_token":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"admin_remove_staff":
{ Args: { "p_user_id": string }; Returns: string
                           },
"admin_require_identity_again":
{ Args: { "p_days"?: number,"p_part"?: string,"p_reason"?: string,"p_user": string }; Returns: undefined
                           },
"admin_reset_phrase":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"admin_reset_test_data":
{ Args: { "p_confirm": string }; Returns: Json
                           },
"admin_resolve_online_payment":
{ Args: { "p_decision": string,"p_note": string,"p_tx_id": string }; Returns: string
                           },
"admin_restore_product":
{ Args: { "p_id": string }; Returns: undefined
                           },
"admin_retry_notification":
{ Args: { "p_id": number }; Returns: undefined
                           },
"admin_review_application":
{ Args: { "p_id": string,"p_note"?: string,"p_status": string }; Returns: undefined
                           },
"admin_review_change":
{ Args: { "p_approve": boolean,"p_id": string,"p_note"?: string }; Returns: (string)[]
                           },
"admin_review_identity":
{ Args: { "p_approve": boolean,"p_id": string,"p_note"?: string,"p_photo_path"?: string }; Returns: undefined
                           },
"admin_review_payment":
{ Args: { "p_decision": string,"p_note"?: string,"p_submission_id": string }; Returns: undefined
                           },
"admin_review_product":
{ Args: { "p_approve": boolean,"p_id": string,"p_note"?: string }; Returns: undefined
                           },
"admin_review_shop_promotion":
{ Args: { "p_approve": boolean,"p_id": string,"p_note": string }; Returns: undefined
                           },
"admin_review_topup":
{ Args: { "p_decision": string,"p_note"?: string,"p_topup_id": string }; Returns: Json
                           },
"admin_revoke_promotion":
{ Args: { "p_promotion_id": string,"p_reason": string }; Returns: undefined
                           },
"admin_ring_couriers":
{ Args: { "p_order": string }; Returns: string
                           },
"admin_sales_report":
{ Args: { "p_from": string,"p_to": string }; Returns: Json
                           },
"admin_save_hr_ticket_template":
{ Args: { "p_active": boolean,"p_body": string,"p_key": string,"p_priority": string,"p_title": string }; Returns: undefined
                           },
"admin_save_kpi_target":
{ Args: { "p_metric": string,"p_period": string,"p_profile_id"?: string,"p_target": number }; Returns: undefined
                           },
"admin_save_partner_shop":
{ Args: { "p": Json,"p_id": string }; Returns: string
                           },
"admin_save_role":
{ Args: { "p_description": string,"p_name": string,"p_permissions": (string)[],"p_role_id": number }; Returns: number
                           } |
{ Args: { "p_description": string,"p_name": string,"p_permissions": (string)[],"p_role_id": number,"p_view": (string)[] }; Returns: number
                           },
"admin_save_shop_legal":
{ Args: { "p": Json,"p_shop": string }; Returns: undefined
                           },
"admin_save_staff_hr":
{ Args: { "p": Json,"p_profile": string }; Returns: undefined
                           },
"admin_save_team":
{ Args: { "p_description"?: string,"p_id": number,"p_name": string }; Returns: number
                           },
"admin_save_terms_draft":
{ Args: { "p_app": string,"p_body_am": string,"p_body_en": string,"p_title_am": string,"p_title_en": string }; Returns: string
                           },
"admin_save_ticket_template":
{ Args: { "p": Json }; Returns: number
                           },
"admin_save_vehicle":
{ Args: { "p": Json,"p_id": string }; Returns: string
                           },
"admin_security_events":
{ Args: { "p_email"?: string,"p_from"?: string,"p_kind"?: string,"p_limit"?: number,"p_search"?: string,"p_to"?: string }; Returns: {
              "created_at": string,"email": string,"id": number,"ip_hash": string,"kind": string,"metadata": Json,"user_agent": string,"user_name": string
            }[]
                           },
"admin_security_reviews":
{ Args: { "p_limit"?: number }; Returns: {
              "note": string,"reviewed_at": string,"reviewed_by_name": string,"subject": string,"subject_type": string
            }[]
                           },
"admin_set_app_sound":
{ Args: { "p_kind": string,"p_path": string }; Returns: undefined
                           },
"admin_set_auto_assign":
{ Args: { "p_on": boolean }; Returns: undefined
                           },
"admin_set_courier_dispatch":
{ Args: { "p_fresh_minutes": number,"p_idle_minutes": number,"p_radius_km"?: number }; Returns: undefined
                           },
"admin_set_courier_fee":
{ Args: { "p_fee": number }; Returns: undefined
                           },
"admin_set_courier_ringtone":
{ Args: { "p_path": string }; Returns: undefined
                           },
"admin_set_customer_active":
{ Args: { "p_active": boolean,"p_reason"?: string,"p_user_id": string }; Returns: undefined
                           },
"admin_set_default_commission":
{ Args: { "p_pct": number }; Returns: undefined
                           },
"admin_set_delivery_monitor":
{ Args: { "p": Json }; Returns: undefined
                           },
"admin_set_delivery_pricing":
{ Args: { "p": Json }; Returns: undefined
                           },
"admin_set_duty":
{ Args: { "p_on": boolean,"p_user_id": string }; Returns: Json
                           },
"admin_set_identity_required":
{ Args: { "p_on": boolean }; Returns: undefined
                           },
"admin_set_licence_price":
{ Args: { "p_price": number,"p_shop": string }; Returns: undefined
                           },
"admin_set_marketplace_options":
{ Args: { "p_extra_stop_pct": number,"p_selling": boolean }; Returns: undefined
                           },
"admin_set_member_permissions":
{ Args: { "p_permissions": (string)[],"p_user_id": string }; Returns: undefined
                           } |
{ Args: { "p_permissions": (string)[],"p_user_id": string,"p_view": (string)[] }; Returns: undefined
                           },
"admin_set_online_payment":
{ Args: { "p_enabled": boolean,"p_provider": string,"p_test_mode": boolean }; Returns: undefined
                           },
"admin_set_online_payment_testers":
{ Args: { "p_emails": (string)[] }; Returns: (string)[]
                           },
"admin_set_order_flow":
{ Args: { "p_accept_hours": number,"p_ring_minutes": number }; Returns: undefined
                           },
"admin_set_partner_owner":
{ Args: { "p_owner": boolean,"p_profile": string }; Returns: undefined
                           },
"admin_set_partner_staff":
{ Args: { "p_profile": string,"p_shop": string }; Returns: undefined
                           },
"admin_set_pending_payment_alerts":
{ Args: { "p_on": boolean }; Returns: undefined
                           },
"admin_set_priority_rule":
{ Args: { "p_category": string,"p_impact": string,"p_priority": number,"p_scope": string }; Returns: undefined
                           },
"admin_set_product_access":
{ Args: { "p_on": boolean,"p_profile": string }; Returns: undefined
                           },
"admin_set_receipt_archive":
{ Args: { "p_email": string }; Returns: undefined
                           },
"admin_set_shop_location":
{ Args: { "p_label"?: string,"p_lat": number,"p_lng": number,"p_shop": string }; Returns: undefined
                           },
"admin_set_shop_marketplace":
{ Args: { "p_commission_pct": number,"p_id": string,"p_is_pickup": boolean,"p_sells": boolean }; Returns: undefined
                           },
"admin_set_sms_settings":
{ Args: { "p_auto_approve": boolean,"p_daily_limit": number,"p_enabled": boolean,"p_on_signup": boolean,"p_provider": string,"p_signin_mode": string,"p_test_mode": boolean,"p_test_phones": (string)[] }; Returns: undefined
                           },
"admin_set_staff_manager":
{ Args: { "p_manager_id": string,"p_user_id": string }; Returns: undefined
                           },
"admin_set_staff_role":
{ Args: { "p_is_active": boolean,"p_role_key": string,"p_user_id": string }; Returns: undefined
                           },
"admin_set_staff_team":
{ Args: { "p_team_id": number,"p_user_id": string }; Returns: undefined
                           },
"admin_set_telegram_feed":
{ Args: { "p_admin": boolean,"p_notifications": boolean,"p_order_progress"?: boolean,"p_security": boolean }; Returns: undefined
                           },
"admin_set_trip_pay":
{ Args: { "p": Json }; Returns: undefined
                           },
"admin_shop_billing":
{ Args: { "p_shop": string }; Returns: Json
                           },
"admin_shop_commission":
{ Args: { "p_shop": string }; Returns: number
                           },
"admin_shop_products":
{ Args: { "p_shop": string }; Returns: Json
                           },
"admin_shop_promotions":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_sign_out_user":
{ Args: { "p_user_id": string }; Returns: number
                           },
"admin_signed_in_users":
{ Args: { "p_search"?: string }; Returns: {
              "email": string,"full_name": string,"ip": string,"is_staff": boolean,"last_active_at": string,"member_id": string,"role_name": string,"session_id": string,"signed_in_at": string,"user_agent": string,"user_id": string
            }[]
                           },
"admin_sms_stats":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_staff_email_changed":
{ Args: { "p_old": string,"p_user": string }; Returns: undefined
                           },
"admin_staff_email_check":
{ Args: { "p_email": string,"p_user": string }; Returns: string
                           },
"admin_staff_email_pass":
{ Args: { "p_email": string }; Returns: undefined
                           },
"admin_staff_kpis":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "full_name": string,"instore_sales": number,"instore_sales_etb": number,"is_active": boolean,"member_id": string,"order_steps": number,"orders_completed": number,"payment_review_minutes": number,"payments_approved": number,"payments_rejected": number,"role_name": string,"ticket_first_reply_hours": number,"ticket_rating": number,"ticket_replies": number,"ticket_resolution_hours": number,"tickets_resolved": number,"topups_approved": number,"topups_rejected": number,"user_id": string
            }[]
                           },
"admin_staff_locks":
{ Args: Record<PropertyKey, never>; Returns: {
              "last_where": string,"locked_at": string,"user_id": string
            }[]
                           },
"admin_stalled_checkouts":
{ Args: { "p_hours"?: number }; Returns: {
              "amount_etb": number,"email": string,"entity_id": string,"full_name": string,"item_count": number,"items": Json,"kind": string,"phone": string,"reference": string,"since": string,"status": string,"user_id": string
            }[]
                           },
"admin_start_preparing":
{ Args: { "p_order_id": string,"p_staff": string }; Returns: undefined
                           },
"admin_support_ticket_messages":
{ Args: { "p_from": string,"p_limit"?: number,"p_to": string }; Returns: {
              "app": string,"author": string,"author_member_id": string,"body": string,"has_image": boolean,"internal": boolean,"message_id": number,"sender": string,"sent_at": string,"ticket_number": string,"ticket_status": string
            }[]
                           },
"admin_support_tickets":
{ Args: { "p_from"?: string,"p_limit"?: number,"p_search"?: string,"p_status"?: string,"p_to"?: string }; Returns: {
              "assigned_name": string,"category": string,"closed_at": string,"created_at": string,"customer_name": string,"details": string,"email": string,"id": string,"last_message_at": string,"member_id": string,"messages": number,"order_id": string,"order_number": string,"rating": number,"rating_comment": string,"resolved_at": string,"status": string,"subject": string,"ticket_number": string,"user_id": string
            }[]
                           },
"admin_support_tickets_export":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "app": string,"assigned_name": string,"category": string,"closed_at": string,"created_at": string,"details": string,"last_message_at": string,"member_id": string,"messages": number,"order_number": string,"person": string,"priority": number,"queue": number,"rating": number,"rating_comment": string,"resolved_at": string,"status": string,"subject": string,"ticket_number": string
            }[]
                           },
"admin_suspicious_customers":
{ Args: { "p_days"?: number }; Returns: {
              "blocked": boolean,"cancelled_unpaid": number,"deactivated": boolean,"email": string,"expired_orders": number,"failed_logins": number,"full_name": string,"idle_basket_hours": number,"reasons": (string)[],"rejected_payments": number,"rejected_topups": number,"reused_receipts": number,"user_id": string
            }[]
                           },
"admin_suspicious_emails":
{ Args: { "p_days"?: number }; Returns: {
              "blocked": boolean,"blocked_attempts": number,"email": string,"failed_admin": number,"failed_customer": number,"failed_mfa": number,"has_account": boolean,"is_staff": boolean,"last_seen": string,"networks": number,"rate_limited": number,"score": number
            }[]
                           },
"admin_system_health":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_take_down_product":
{ Args: { "p_id": string,"p_reason": string }; Returns: undefined
                           },
"admin_telegram_feed":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_temporary_password":
{ Args: { "p_user_id": string }; Returns: string
                           },
"admin_terms_acceptances":
{ Args: Record<PropertyKey, never>; Returns: {
              "accepted": number,"app": string,"version": number
            }[]
                           },
"admin_terms_draft":
{ Args: { "p_app": string }; Returns: {
              "body_am": string,"body_en": string,"title_am": string,"title_en": string,"updated_at": string,"updated_by_name": string
            }[]
                           },
"admin_ticket":
{ Args: { "p_ticket_id": string }; Returns: Json
                           },
"admin_ticket_chat":
{ Args: { "p_after"?: number,"p_ticket_id": string }; Returns: Json
                           },
"admin_ticket_counts":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_ticket_decide":
{ Args: { "p_approve": boolean,"p_note": string,"p_ticket_id": string,"p_user"?: string }; Returns: Json
                           },
"admin_ticket_move":
{ Args: { "p_level": number,"p_note": string,"p_ticket_id": string }; Returns: undefined
                           },
"admin_ticket_queue":
{ Args: { "p_level": number,"p_search"?: string,"p_state"?: string }; Returns: {
              "assigned_name": string,"category": string,"created_at": string,"id": string,"impact": string,"last_message_at": string,"level_changed_at": string,"member_id": string,"priority": number,"request_kind": string,"request_status": string,"requester": string,"shop": string,"source": string,"status": string,"subject": string,"ticket_number": string,"waiting_on_us": boolean
            }[]
                           },
"admin_ticket_set_priority":
{ Args: { "p_priority": number,"p_ticket_id": string }; Returns: undefined
                           },
"admin_ticket_update":
{ Args: { "p_assignee"?: string,"p_note"?: string,"p_status": string,"p_ticket": string }; Returns: undefined
                           },
"admin_topups_export":
{ Args: { "p_from": string,"p_status"?: string,"p_to": string }; Returns: {
              "account_number": string,"amount_etb": number,"bank_name": string,"created_at": string,"customer_email": string,"customer_name": string,"id": string,"review_note": string,"reviewed_at": string,"reviewed_by_name": string,"status": string,"topup_number": string,"transaction_reference": string
            }[]
                           },
"admin_unassign_promotion":
{ Args: { "p_promotion_id": string,"p_reason": string,"p_user_id": string }; Returns: undefined
                           },
"admin_unblock_email":
{ Args: { "p_email": string }; Returns: Json
                           },
"admin_unlock_account":
{ Args: { "p_email": string }; Returns: undefined
                           },
"admin_update_courier":
{ Args: { "p": Json,"p_courier": string }; Returns: undefined
                           },
"admin_update_customer_details":
{ Args: { "p_date_of_birth"?: string,"p_full_name": string,"p_old_email"?: string,"p_phone": string,"p_sex"?: string,"p_user_id": string }; Returns: undefined
                           },
"admin_update_order_status":
{ Args: { "p_note"?: string,"p_order_id": string,"p_status": Database["public"]['Enums']["order_status"] }; Returns: undefined
                           },
"admin_update_staff_details":
{ Args: { "p_date_of_birth": string,"p_full_name": string,"p_phone": string,"p_sex": string,"p_user_id": string }; Returns: undefined
                           },
"admin_update_ticket":
{ Args: { "p_assigned_to"?: string,"p_image"?: string,"p_internal"?: boolean,"p_message"?: string,"p_status"?: string,"p_ticket_id": string,"p_unassign"?: boolean }; Returns: undefined
                           },
"admin_vehicle_choices":
{ Args: { "p_courier": string }; Returns: {
              "assigned_to": string,"holder": string,"id": string,"kind": string,"make": string,"model": string,"owner": string,"plate_number": string
            }[]
                           },
"admin_void_instore_sale":
{ Args: { "p_order_id": string,"p_reason": string }; Returns: undefined
                           },
"admin_wallet_balances":
{ Args: { "p_limit"?: number,"p_search"?: string }; Returns: {
              "balance_etb": number,"email": string,"full_name": string,"last_activity": string,"user_id": string
            }[]
                           },
"allow_phone_signup":
{ Args: { "p_email": string }; Returns: undefined
                           },
"app_reset_done":
{ Args: { "p_user_id": string }; Returns: undefined
                           },
"app_session_verify":
{ Args: { "p_how": string,"p_session_id": string,"p_user_id": string }; Returns: boolean
                           },
"app_sounds":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"approve_invited_customer":
{ Args: { "p_user_id": string }; Returns: undefined
                           },
"bill_shop_licences":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"bootstrap_super_admin":
{ Args: { "p_full_name": string,"p_user_id": string }; Returns: undefined
                           },
"business_order_history":
{ Args: { "p_days"?: number }; Returns: Json
                           },
"calendar_event_delete":
{ Args: { "p_id": string }; Returns: undefined
                           },
"calendar_event_save":
{ Args: { "p": Json }; Returns: string
                           },
"calendar_items":
{ Args: { "p_from": string,"p_to": string }; Returns: Json
                           },
"cancel_stock_alert":
{ Args: { "p_product_id": string }; Returns: undefined
                           },
"chat_admin_rooms":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"chat_archive_room":
{ Args: { "p_archived": boolean,"p_room": string }; Returns: undefined
                           },
"chat_browse":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"chat_create_room":
{ Args: { "p_kind": string,"p_members"?: (string)[],"p_name": string,"p_private"?: boolean,"p_topic"?: string }; Returns: string
                           },
"chat_delete":
{ Args: { "p_message": number }; Returns: undefined
                           },
"chat_direct":
{ Args: { "p_profile": string }; Returns: string
                           },
"chat_directory":
{ Args: { "p_search"?: string,"p_team"?: number }; Returns: Json
                           },
"chat_edit":
{ Args: { "p_body": string,"p_message": number }; Returns: undefined
                           },
"chat_hide_direct":
{ Args: { "p_hidden"?: boolean,"p_room": string }; Returns: undefined
                           },
"chat_join":
{ Args: { "p_room": string }; Returns: undefined
                           },
"chat_leave":
{ Args: { "p_room": string }; Returns: undefined
                           },
"chat_my_rooms":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"chat_people":
{ Args: { "p_search"?: string }; Returns: Json
                           },
"chat_room":
{ Args: { "p_after"?: number,"p_room": string }; Returns: Json
                           },
"chat_send":
{ Args: { "p_body": string,"p_room": string }; Returns: number
                           },
"chat_set_member":
{ Args: { "p_member": boolean,"p_profile": string,"p_room": string }; Returns: undefined
                           },
"chat_update_room":
{ Args: { "p_name": string,"p_room": string,"p_topic": string }; Returns: undefined
                           },
"check_rate_limit":
{ Args: { "p_key": string,"p_limit": number,"p_window_seconds": number }; Returns: boolean
                           },
"claim_notifications":
{ Args: { "p_limit"?: number }; Returns: {
              "attachment_bucket": string | null,
"attachment_path": string | null,
"attempts": number,
"channel": string,
"created_at": string,
"dedupe_key": string,
"event_type": string,
"id": number,
"last_error": string | null,
"locked_until": string | null,
"max_attempts": number,
"next_attempt_at": string,
"payload": NonNullable<Json>,
"recipient_user_id": string | null,
"sent_at": string | null,
"status": Database["public"]['Enums']["notification_status"]
            }[]
                          SetofOptions: {
        from: "*"
        to: "notifications_outbox"
        isOneToOne: false
        isSetofReturn: true
      } },
"claim_outbox":
{ Args: { "p_channel": string,"p_limit"?: number }; Returns: {
              "attachment_bucket": string | null,
"attachment_path": string | null,
"attempts": number,
"channel": string,
"created_at": string,
"dedupe_key": string,
"event_type": string,
"id": number,
"last_error": string | null,
"locked_until": string | null,
"max_attempts": number,
"next_attempt_at": string,
"payload": NonNullable<Json>,
"recipient_user_id": string | null,
"sent_at": string | null,
"status": Database["public"]['Enums']["notification_status"]
            }[]
                          SetofOptions: {
        from: "*"
        to: "notifications_outbox"
        isOneToOne: false
        isSetofReturn: true
      } },
"claim_push_device":
{ Args: { "p_auth": string,"p_endpoint": string,"p_locale"?: string,"p_p256dh": string }; Returns: undefined
                           },
"claim_telegram":
{ Args: { "p_limit"?: number,"p_security": boolean }; Returns: {
              "attachment_bucket": string | null,
"attachment_path": string | null,
"attempts": number,
"channel": string,
"created_at": string,
"dedupe_key": string,
"event_type": string,
"id": number,
"last_error": string | null,
"locked_until": string | null,
"max_attempts": number,
"next_attempt_at": string,
"payload": NonNullable<Json>,
"recipient_user_id": string | null,
"sent_at": string | null,
"status": Database["public"]['Enums']["notification_status"]
            }[]
                          SetofOptions: {
        from: "*"
        to: "notifications_outbox"
        isOneToOne: false
        isSetofReturn: true
      } },
"claim_telegram_groups":
{ Args: { "p_groups": (string)[],"p_limit"?: number }; Returns: {
              "attachment_bucket": string | null,
"attachment_path": string | null,
"attempts": number,
"channel": string,
"created_at": string,
"dedupe_key": string,
"event_type": string,
"id": number,
"last_error": string | null,
"locked_until": string | null,
"max_attempts": number,
"next_attempt_at": string,
"payload": NonNullable<Json>,
"recipient_user_id": string | null,
"sent_at": string | null,
"status": Database["public"]['Enums']["notification_status"]
            }[]
                          SetofOptions: {
        from: "*"
        to: "notifications_outbox"
        isOneToOne: false
        isSetofReturn: true
      } },
"close_stale_tickets":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"code_account_for":
{ Args: { "p_email": string,"p_phone": string }; Returns: Json
                           },
"code_issue":
{ Args: { "p_channel": string,"p_code_hash": string,"p_ip_hash": string,"p_purpose": string,"p_secret_hash": string,"p_target": string,"p_user_id": string }; Returns: string
                           },
"code_reset_ok":
{ Args: { "p_id": string,"p_secret_hash": string,"p_user_id": string }; Returns: boolean
                           },
"collect_shop":
{ Args: { "p_shop": string }; Returns: {
              "city": string,"city_am": string,"id": string,"zone_id": string
            }[]
                           },
"complete_notification":
{ Args: { "p_error"?: string,"p_id": number,"p_success": boolean }; Returns: undefined
                           },
"confirm_online_payment":
{ Args: { "p_amount_etb": number,"p_data"?: Json,"p_provider": string,"p_provider_reference": string,"p_tx_ref": string }; Returns: string
                           },
"courier_available":
{ Args: Record<PropertyKey, never>; Returns: {
              "city": string,"order_id": string,"order_number": string,"paid_at": string,"partner_shop": string,"pay_etb": number
            }[]
                           },
"courier_cities":
{ Args: Record<PropertyKey, never>; Returns: {
              "id": string,"name_en": string
            }[]
                           },
"courier_clear_notifications":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"courier_decline":
{ Args: { "p_order_id": string,"p_reason": string }; Returns: undefined
                           },
"courier_delete_notification":
{ Args: { "p_id": number }; Returns: undefined
                           },
"courier_deliver":
{ Args: { "p_code": string,"p_order_id": string }; Returns: boolean
                           },
"courier_deliveries":
{ Args: Record<PropertyKey, never>; Returns: {
              "active": boolean,"address_line": string,"assigned_at": string,"cancel_note": string,"city": string,"customer_name": string,"customer_phone": string,"delivered_at": string,"delivery_instructions": string,"fail_reason": string,"handoff_code": string,"handoff_courier_done": boolean,"handoff_shop_done": boolean,"order_id": string,"order_number": string,"partner_hours": string,"partner_landmark": string,"partner_map_url": string,"partner_phone": string,"partner_shop": string,"picked_up_at": string,"ready": boolean,"status": string
            }[]
                           },
"courier_fail":
{ Args: { "p_order_id": string,"p_reason": string }; Returns: undefined
                           },
"courier_handoff":
{ Args: { "p_order_id": string,"p_shop_code": string }; Returns: boolean
                           },
"courier_location_me":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"courier_map_shops":
{ Args: Record<PropertyKey, never>; Returns: {
              "address_line": string,"id": string,"is_pickup": boolean,"landmark": string,"lat": number,"lng": number,"name": string,"sells": boolean
            }[]
                           },
"courier_mark_notifications_read":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"courier_me":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"courier_next_stop":
{ Args: Record<PropertyKey, never>; Returns: {
              "address_line": string,"kind": string,"landmark": string,"lat": number,"lng": number,"name": string,"order_id": string,"order_number": string
            }[]
                           },
"courier_offer_accept":
{ Args: { "p_offer": string }; Returns: string
                           },
"courier_offer_decline":
{ Args: { "p_offer": string,"p_reason"?: string }; Returns: undefined
                           },
"courier_offers_me":
{ Args: Record<PropertyKey, never>; Returns: {
              "city": string,"distance_km": number,"expires_at": string,"offer_id": string,"order_id": string,"order_number": string,"partner_shop": string,"pay_etb": number,"seconds_left": number,"shops": number
            }[]
                           },
"courier_payouts_history":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"courier_pick_up":
{ Args: { "p_order_id": string }; Returns: undefined
                           },
"courier_set_bank":
{ Args: { "p_account_holder": string,"p_account_number": string,"p_bank_name": string }; Returns: Json
                           },
"courier_set_duty":
{ Args: { "p_on": boolean,"p_zone_ids"?: (string)[] }; Returns: undefined
                           },
"courier_set_location":
{ Args: { "p_accuracy"?: number,"p_device"?: string,"p_lat": number,"p_lng": number }; Returns: boolean
                           },
"courier_shop_stops":
{ Args: Record<PropertyKey, never>; Returns: {
              "address_line": string,"city": string,"code": string,"items": number,"landmark": string,"locked": boolean,"map_url": string,"opening_hours": string,"order_id": string,"order_number": string,"part_id": string,"phone": string,"shop": string,"status": string
            }[]
                           },
"courier_start_work":
{ Args: { "p_accuracy": number,"p_device": string,"p_lat": number,"p_lng": number }; Returns: undefined
                           },
"courier_take":
{ Args: { "p_order_id": string }; Returns: undefined
                           },
"courier_update_details":
{ Args: { "p_phone": string }; Returns: undefined
                           },
"create_order":
{ Args: { "p_input": Json }; Returns: Json
                           },
"create_order_for_user":
{ Args: { "p_input": Json,"p_user_id": string }; Returns: Json
                           },
"customer_cancel_order":
{ Args: { "p_order_id": string,"p_reason"?: string }; Returns: undefined
                           },
"customer_create_ticket":
{ Args: { "p_category": string,"p_details": string,"p_order_number": string,"p_subject": string }; Returns: Json
                           },
"customer_identity":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"customer_rate_ticket":
{ Args: { "p_comment"?: string,"p_rating": number,"p_ticket_id": string }; Returns: undefined
                           },
"customer_reply_ticket":
{ Args: { "p_body": string,"p_image"?: string,"p_ticket_id": string }; Returns: undefined
                           },
"customer_save_identity":
{ Args: { "p": Json }; Returns: undefined
                           },
"customer_start_online_payment":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"customer_ticket_chat":
{ Args: { "p_after"?: number,"p_ticket_id": string }; Returns: Json
                           },
"customer_ticket_seen":
{ Args: { "p_ticket_id": string }; Returns: undefined
                           },
"customer_ticket_to_rate":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"customer_ticket_unread":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"delete_my_product_review":
{ Args: { "p_product_id": string }; Returns: undefined
                           },
"delivery_monitor_tick":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"email_contact_free":
{ Args: { "p_email": string,"p_user_id": string }; Returns: boolean
                           },
"email_mark_verified":
{ Args: { "p_email": string,"p_user_id": string }; Returns: boolean
                           },
"email_verification_status":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"end_my_other_sessions":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"expire_unpaid_orders":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"fail_online_payment":
{ Args: { "p_data"?: Json,"p_provider": string,"p_status": string,"p_tx_ref": string }; Returns: string
                           },
"house_shop_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"hr_change_status":
{ Args: { "p": Json,"p_employee": string }; Returns: string
                           },
"hr_course_assign":
{ Args: { "p_course": string,"p_due"?: string,"p_profiles": (string)[] }; Returns: number
                           },
"hr_course_save":
{ Args: { "p": Json }; Returns: string
                           },
"hr_course_unassign":
{ Args: { "p_assignment": string }; Returns: undefined
                           },
"hr_link_account":
{ Args: { "p_employee": string,"p_profile": string }; Returns: undefined
                           },
"hr_mark_session":
{ Args: { "p_session": string,"p_user": string }; Returns: boolean
                           },
"hr_news_ack":
{ Args: { "p_id": string }; Returns: undefined
                           },
"hr_news_delete":
{ Args: { "p_id": string }; Returns: undefined
                           },
"hr_news_save":
{ Args: { "p": Json }; Returns: string
                           },
"hr_save_employee":
{ Args: { "p": Json }; Returns: string
                           },
"hr_set_emergency":
{ Args: { "p_employee": string,"p_name": string,"p_phone": string }; Returns: undefined
                           },
"hr_set_leave_allowance":
{ Args: { "p_days": number,"p_employee": string }; Returns: undefined
                           },
"hr_set_personal":
{ Args: { "p_date_of_birth": string,"p_employee": string,"p_sex": string }; Returns: undefined
                           },
"hr_set_photo":
{ Args: { "p_employee": string,"p_path": string }; Returns: undefined
                           },
"internal_ticket_caller":
{ Args: { "p_ticket": string }; Returns: Json
                           },
"internal_ticket_counts":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"internal_ticket_people":
{ Args: Record<PropertyKey, never>; Returns: {
              "engineer": boolean,"full_name": string,"id": string,"user_id": string
            }[]
                           },
"is_email_blocked":
{ Args: { "p_email": string }; Returns: boolean
                           },
"leave_cancel":
{ Args: { "p_id": string }; Returns: undefined
                           },
"leave_hr_decide":
{ Args: { "p_approve": boolean,"p_id": string,"p_note"?: string }; Returns: undefined
                           },
"leave_manager_decide":
{ Args: { "p_approve": boolean,"p_id": string,"p_note"?: string }; Returns: undefined
                           },
"leave_request":
{ Args: { "p": Json }; Returns: string
                           },
"login_email_for_phone":
{ Args: { "p_phone": string }; Returns: string
                           },
"login_is_locked":
{ Args: { "p_email": string }; Returns: boolean
                           },
"login_record_failure":
{ Args: { "p_email": string,"p_where": string }; Returns: boolean
                           },
"login_record_success":
{ Args: { "p_email": string }; Returns: undefined
                           },
"marketplace_public":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"merchant_access":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"merchant_add_agent":
{ Args: { "p_invite": string,"p_user": string }; Returns: undefined
                           },
"merchant_add_image":
{ Args: { "p_path": string,"p_product": string }; Returns: string
                           },
"merchant_billing":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"merchant_create_product":
{ Args: { "p": Json,"p_stock": number }; Returns: string
                           },
"merchant_end_promotion":
{ Args: { "p_id": string }; Returns: string
                           },
"merchant_licence_price":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"merchant_new_order_signal":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"merchant_order_feedback":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"merchant_part_accept":
{ Args: { "p_part": string }; Returns: undefined
                           },
"merchant_part_cancel":
{ Args: { "p_part": string,"p_reason": string }; Returns: undefined
                           },
"merchant_part_collect":
{ Args: { "p_part": string,"p_pin": string }; Returns: boolean
                           },
"merchant_part_handover":
{ Args: { "p_code": string,"p_part": string }; Returns: boolean
                           },
"merchant_part_ready":
{ Args: { "p_part": string }; Returns: undefined
                           },
"merchant_parts":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"merchant_payouts":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"merchant_prepare_agent":
{ Args: { "p_email": string,"p_full_name": string }; Returns: string
                           },
"merchant_products":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"merchant_promotions":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"merchant_remove_image":
{ Args: { "p_image": string }; Returns: string
                           },
"merchant_remove_product_access":
{ Args: { "p_profile": string }; Returns: undefined
                           },
"merchant_save_promotion":
{ Args: { "p_code": string,"p_ends": string,"p_id"?: string,"p_max"?: number,"p_min"?: number,"p_product"?: string,"p_starts"?: string,"p_title": string,"p_type": string,"p_value": number }; Returns: string
                           },
"merchant_set_agent_active":
{ Args: { "p_active": boolean,"p_profile": string }; Returns: undefined
                           },
"merchant_set_bank":
{ Args: { "p_account_holder": string,"p_account_number": string,"p_bank_name": string }; Returns: Json
                           },
"merchant_set_product_state":
{ Args: { "p_id": string,"p_state": string }; Returns: undefined
                           },
"merchant_set_shop_location":
{ Args: { "p_label"?: string,"p_lat": number,"p_lng": number }; Returns: undefined
                           },
"merchant_set_stock":
{ Args: { "p_id": string,"p_quantity": number }; Returns: undefined
                           },
"merchant_team":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"merchant_telegram_code":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"merchant_telegram_set_username":
{ Args: { "p_username": string }; Returns: Json
                           },
"merchant_telegram_status":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"merchant_telegram_test":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"merchant_telegram_unlink":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"merchant_update_product":
{ Args: { "p": Json,"p_id": string }; Returns: string
                           },
"metrics_snapshot":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"metrics_snapshot_for":
{ Args: { "p_token": string }; Returns: Json
                           },
"monitoring_heartbeat":
{ Args: { "p_token": string }; Returns: Json
                           },
"monitoring_report":
{ Args: { "p_alerts": Json,"p_push_error"?: string,"p_push_ok"?: boolean,"p_token": string }; Returns: number
                           },
"my_account_delete_check":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_admin_context":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_course":
{ Args: { "p_assignment": string }; Returns: Json
                           },
"my_course_complete":
{ Args: { "p_answers": Json,"p_assignment": string,"p_confirm": boolean }; Returns: Json
                           },
"my_course_start":
{ Args: { "p_assignment": string }; Returns: undefined
                           },
"my_document_path":
{ Args: { "p_id": string }; Returns: string
                           },
"my_documents":
{ Args: Record<PropertyKey, never>; Returns: {
              "created_at": string,"expires_on": string,"id": string,"issued_on": string,"kind": string,"mime": string,"size_bytes": number,"title": string
            }[]
                           },
"my_employee":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_identity":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_leave_summary":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_offers":
{ Args: Record<PropertyKey, never>; Returns: {
              "code": string,"description_am": string,"description_en": string,"discount_type": string,"discount_value": number,"ends_at": string,"min_order_etb": number,"title_am": string,"title_en": string
            }[]
                           },
"my_phone_available":
{ Args: { "p_phone": string }; Returns: boolean
                           },
"my_product_review":
{ Args: { "p_product_id": string }; Returns: Json
                           },
"my_staff_status":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_team_members":
{ Args: Record<PropertyKey, never>; Returns: {
              "full_name": string,"id": string,"user_id": string
            }[]
                           },
"my_ticket_queue":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"online_payment_for_me":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"online_payment_status":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"order_flow_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"order_flow_tick":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"orphan_ticket_images":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"partner_hand_over":
{ Args: { "p_order_id": string,"p_pin": string }; Returns: boolean
                           },
"partner_me":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"partner_orders":
{ Args: Record<PropertyKey, never>; Returns: {
              "at_shop_at": string,"cancel_note": string,"cancelled_at": string,"collected_at": string,"courier_confirmed": boolean,"courier_name": string,"courier_phone": string,"customer_name": string,"customer_phone": string,"handoff_locked": boolean,"order_id": string,"order_number": string,"paid_at": string,"pin_locked": boolean,"shop_code": string,"shop_confirmed": boolean,"stage": string,"status": string
            }[]
                           },
"partner_receive":
{ Args: { "p_courier_code": string,"p_order_id": string }; Returns: boolean
                           },
"partner_ticket":
{ Args: { "p_ticket_id": string }; Returns: Json
                           },
"partner_ticket_chat":
{ Args: { "p_after"?: number,"p_ticket_id": string }; Returns: Json
                           },
"partner_ticket_create":
{ Args: { "p_category": string,"p_details": string,"p_request"?: Json,"p_request_kind"?: string,"p_subject": string }; Returns: Json
                           },
"partner_ticket_reply":
{ Args: { "p_body": string,"p_image"?: string,"p_ticket_id": string }; Returns: undefined
                           },
"partner_ticket_unread":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"partner_tickets":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"payout_schedule":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"pickup_shop_fees":
{ Args: { "p_product_ids": (string)[] }; Returns: {
              "fee_etb": number,"km": number,"shop_id": string
            }[]
                           },
"portal_mark_session":
{ Args: { "p_portal": string,"p_session": string,"p_user": string }; Returns: boolean
                           },
"public_partner_shops":
{ Args: Record<PropertyKey, never>; Returns: {
              "address_line": string,"city": string,"city_am": string,"fee_etb": number,"id": string,"landmark": string,"lat": number,"lng": number,"map_url": string,"name": string,"opening_hours": string,"phone": string,"zone_id": string
            }[]
                           },
"purge_security_events":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"purge_stale_telegram_feed":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"push_targets":
{ Args: { "p_user_id": string }; Returns: {
              "auth": string,"endpoint": string,"id": string,"locale": string,"p256dh": string
            }[]
                           },
"queue_excel_copy":
{ Args: { "p_by"?: string,"p_file_name": string,"p_path": string,"p_rows"?: number,"p_title": string }; Returns: undefined
                           },
"quote_promotion":
{ Args: { "p_code": string,"p_items": Json,"p_user_id": string }; Returns: Json
                           },
"receipt_archive_email":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"record_app_install":
{ Args: { "p_device_id": string,"p_platform": string,"p_user_id"?: string }; Returns: undefined
                           },
"record_cron_run":
{ Args: { "p_detail"?: Json,"p_name": string,"p_ok": boolean }; Returns: undefined
                           },
"record_payment_webhook":
{ Args: { "p_body": Json,"p_event_key": string,"p_provider": string,"p_tx_ref": string }; Returns: boolean
                           },
"record_security_event":
{ Args: { "p_email"?: string,"p_ip_hash"?: string,"p_kind": string,"p_metadata"?: Json,"p_user_agent"?: string,"p_user_id"?: string }; Returns: undefined
                           },
"record_signup_consent":
{ Args: { "p_user": string }; Returns: undefined
                           },
"record_upload_scan":
{ Args: { "p_duration_ms"?: number,"p_file_type": string,"p_findings"?: string,"p_ref": string,"p_result": string,"p_sha256": string,"p_size": number,"p_source": string,"p_user_id": string }; Returns: undefined
                           },
"request_stock_alert":
{ Args: { "p_product_id": string }; Returns: undefined
                           },
"reset_storage_leftovers":
{ Args: { "p_before": string,"p_limit"?: number }; Returns: {
              "bucket": string,"name": string
            }[]
                           },
"service_change_move":
{ Args: { "p_note"?: string,"p_phase": string,"p_ticket": string }; Returns: undefined
                           },
"service_create":
{ Args: { "p": Json }; Returns: Json
                           },
"service_find":
{ Args: { "p_number": string }; Returns: Json
                           },
"service_list":
{ Args: { "p_limit"?: number,"p_scope"?: string,"p_search"?: string,"p_state"?: string,"p_type"?: string }; Returns: {
              "assignee": string,"assignee_id": string,"breached": boolean,"created_at": string,"due_at": string,"group_name": string,"id": string,"legacy_number": string,"number": string,"phase": string,"priority": number,"record_type": string,"requester": string,"requester_kind": string,"source": string,"state": string,"status": string,"title": string,"updated_at": string
            }[]
                           },
"service_raise_incident":
{ Args: { "p": Json,"p_ticket": string }; Returns: Json
                           },
"service_requester":
{ Args: { "p_id": string,"p_source": string }; Returns: Json
                           },
"service_resolve":
{ Args: { "p_code": string,"p_id": string,"p_notes": string,"p_source": string,"p_status": string }; Returns: undefined
                           },
"service_update":
{ Args: { "p": Json,"p_ticket": string }; Returns: undefined
                           },
"session_is_current":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"shop_order_message":
{ Args: { "p_part": string }; Returns: Json
                           },
"shop_telegram_chat":
{ Args: { "p_shop": string }; Returns: Json
                           },
"signup_email_allowed":
{ Args: { "p_email": string }; Returns: boolean
                           },
"signup_identity_check":
{ Args: { "p_email": string,"p_phone": string }; Returns: string
                           },
"sms_cleanup":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"sms_code_check":
{ Args: { "p_code_hash": string,"p_id": string,"p_secret_hash": string }; Returns: Json
                           },
"sms_code_get":
{ Args: { "p_id": string,"p_secret_hash": string }; Returns: Json
                           },
"sms_code_issue":
{ Args: { "p_code_hash": string,"p_ip_hash": string,"p_phone": string,"p_purpose": string,"p_secret_hash": string,"p_user_id": string }; Returns: string
                           },
"sms_device_trusted":
{ Args: { "p_token_hash": string,"p_user_id": string }; Returns: boolean
                           },
"sms_required_for":
{ Args: { "p_phone": string }; Returns: Json
                           },
"sms_trust_device":
{ Args: { "p_token_hash": string,"p_user_id": string }; Returns: undefined
                           },
"staff_account_emails":
{ Args: Record<PropertyKey, never>; Returns: {
              "email": string,"id": string
            }[]
                           },
"staff_code_verify":
{ Args: { "p_session_id": string,"p_user_id": string }; Returns: boolean
                           },
"staff_create_ticket":
{ Args: { "p": Json }; Returns: string
                           },
"staff_heartbeat":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"staff_lock_screen":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"staff_reset_account":
{ Args: { "p_email": string }; Returns: Json
                           },
"staff_set_duty":
{ Args: { "p_on": boolean }; Returns: Json
                           },
"staff_set_lock_pin":
{ Args: { "p_current_pin"?: string,"p_pin": string }; Returns: Json
                           },
"staff_set_ticket_available":
{ Args: { "p_on": boolean }; Returns: Json
                           },
"staff_set_work_status":
{ Args: { "p_status": string }; Returns: Json
                           },
"staff_ticket_reply":
{ Args: { "p_body": string,"p_ticket": string }; Returns: undefined
                           },
"staff_ticket_seen":
{ Args: { "p_ticket": string }; Returns: undefined
                           },
"staff_two_step_users":
{ Args: Record<PropertyKey, never>; Returns: {
              "id": string
            }[]
                           },
"staff_unlock_screen":
{ Args: { "p_pin": string }; Returns: Json
                           },
"staff_work_report":
{ Args: { "p_from": string,"p_status"?: string,"p_to": string,"p_user"?: string }; Returns: {
              "day": string,"ended_at": string,"full_name": string,"log_id": number,"minutes": number,"profile_id": string,"role_name": string,"set_by": string,"started_at": string,"status": string,"team": string,"user_id": string
            }[]
                           },
"storage_orphans":
{ Args: { "p_limit"?: number,"p_min_age"?: string }; Returns: {
              "bucket": string,"name": string
            }[]
                           },
"submit_identity_check":
{ Args: { "p_back_path"?: string,"p_doc_expiry"?: string,"p_doc_number": string,"p_doc_type": string,"p_front_path": string,"p_selfie_path": string }; Returns: string
                           },
"submit_identity_document":
{ Args: { "p_back_path"?: string,"p_doc_expiry"?: string,"p_doc_number": string,"p_doc_type": string,"p_front_path": string }; Returns: string
                           },
"submit_identity_selfie":
{ Args: { "p_selfie_path": string }; Returns: string
                           },
"submit_order_feedback":
{ Args: { "p_comment"?: string,"p_order": string,"p_rating": number }; Returns: Json
                           },
"submit_partner_application":
{ Args: { "p": Json }; Returns: Json
                           },
"submit_payment":
{ Args: { "p_input": Json }; Returns: Json
                           },
"submit_product_review":
{ Args: { "p_body"?: string,"p_product_id": string,"p_rating": number }; Returns: undefined
                           },
"submit_wallet_topup":
{ Args: { "p_input": Json,"p_user_id": string }; Returns: Json
                           },
"team_board":
{ Args: Record<PropertyKey, never>; Returns: {
              "full_name": string,"is_active": boolean,"last_active_at": string,"on_duty": boolean,"open_tickets": number,"profile_id": string,"role_name": string,"status_since": string,"team": string,"today_minutes": number,"user_id": string,"waiting_timesheets": number,"work_status": string
            }[]
                           },
"team_performance":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "full_name": string,"lunch": number,"meeting": number,"on_break": number,"orders_completed": number,"payments_reviewed": number,"profile_id": string,"rating": number,"replies": number,"tickets_resolved": number,"user_id": string,"worked": number
            }[]
                           },
"team_set_status":
{ Args: { "p_agent": string,"p_status": string }; Returns: undefined
                           },
"telegram_link_shop":
{ Args: { "p_bot_id": number,"p_chat_id": number,"p_chat_title": string,"p_code": string }; Returns: Json
                           },
"telegram_shop_user_seen":
{ Args: { "p_bot_id": number,"p_chat_id": number,"p_name": string,"p_username": string }; Returns: Json
                           },
"terms_to_accept":
{ Args: { "p_app": string }; Returns: Json
                           },
"ticket_set_impact":
{ Args: { "p_impact": string,"p_ticket_id": string }; Returns: number
                           },
"timesheet_adjust":
{ Args: { "p_day": string,"p_minutes": number,"p_reason": string }; Returns: number
                           },
"timesheet_decide":
{ Args: { "p_approve": boolean,"p_note"?: string,"p_profile": string,"p_week": string }; Returns: undefined
                           },
"timesheet_list":
{ Args: { "p_scope"?: string,"p_week": string }; Returns: {
              "adjust": number,"decided_at": string,"full_name": string,"manager_name": string,"on_break": number,"profile_id": string,"status": string,"submitted_at": string,"team": string,"user_id": string,"worked": number
            }[]
                           },
"timesheet_remove_adjustment":
{ Args: { "p_id": number }; Returns: undefined
                           },
"timesheet_submit":
{ Args: { "p_note"?: string,"p_week": string }; Returns: undefined
                           },
"timesheet_week":
{ Args: { "p_profile": string,"p_week": string }; Returns: Json
                           },
"verify_password":
{ Args: { "p_password": string,"p_user_id": string }; Returns: boolean
                           },
"visitor_create_ticket":
{ Args: { "p_contact": string,"p_details": string,"p_name": string,"p_page"?: string }; Returns: Json
                           }
          }
          Enums: {
            "fulfillment_method": "delivery"|"pickup","inventory_reason": "initial"|"restock"|"adjustment"|"damage"|"return"|"order_reserved"|"order_released","notification_status": "pending"|"processing"|"sent"|"failed"|"dead","order_item_type": "product","order_status": "awaiting_payment"|"pending_verification"|"payment_rejected"|"confirmed"|"processing"|"ready_for_pickup"|"out_for_delivery"|"completed"|"cancelled"|"expired","payment_status": "unpaid"|"pending_verification"|"verified"|"rejected"|"refunded","product_status": "draft"|"active"|"archived","submission_status": "pending"|"verified"|"rejected"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "fulfillment_method": ["delivery", "pickup"],"inventory_reason": ["initial", "restock", "adjustment", "damage", "return", "order_reserved", "order_released"],"notification_status": ["pending", "processing", "sent", "failed", "dead"],"order_item_type": ["product"],"order_status": ["awaiting_payment", "pending_verification", "payment_rejected", "confirmed", "processing", "ready_for_pickup", "out_for_delivery", "completed", "cancelled", "expired"],"payment_status": ["unpaid", "pending_verification", "verified", "rejected", "refunded"],"product_status": ["draft", "active", "archived"],"submission_status": ["pending", "verified", "rejected"]
          }
        }
} as const
