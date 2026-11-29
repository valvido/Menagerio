export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      access_codes: {
        Row: {
          doc: Json
          reservation_resource_id: string
          resource_id: string
          smart_lock_resource_id: string
          status: string
          valid_from: string
          valid_until: string
        }
        Insert: {
          doc: Json
          reservation_resource_id: string
          resource_id: string
          smart_lock_resource_id: string
          status: string
          valid_from: string
          valid_until: string
        }
        Update: {
          doc?: Json
          reservation_resource_id?: string
          resource_id?: string
          smart_lock_resource_id?: string
          status?: string
          valid_from?: string
          valid_until?: string
        }
        Relationships: [
          {
            foreignKeyName: "access_codes_reservation_resource_id_fkey"
            columns: ["reservation_resource_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["resource_id"]
          },
          {
            foreignKeyName: "access_codes_smart_lock_resource_id_fkey"
            columns: ["smart_lock_resource_id"]
            isOneToOne: false
            referencedRelation: "smart_locks"
            referencedColumns: ["resource_id"]
          },
        ]
      }
      agent_held_actions: {
        Row: {
          args: Json
          case_id: string
          created_at: string
          decided_at: string | null
          decided_by_id: string | null
          id: string
          status: Database["public"]["Enums"]["held_action_status"]
          tool: string
          wake: Json
          why: string
        }
        Insert: {
          args: Json
          case_id: string
          created_at?: string
          decided_at?: string | null
          decided_by_id?: string | null
          id?: string
          status?: Database["public"]["Enums"]["held_action_status"]
          tool: string
          wake: Json
          why: string
        }
        Update: {
          args?: Json
          case_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by_id?: string | null
          id?: string
          status?: Database["public"]["Enums"]["held_action_status"]
          tool?: string
          wake?: Json
          why?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_held_actions_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_held_actions_decided_by_id_fkey"
            columns: ["decided_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_switches: {
        Row: {
          agent: string
          changed_at: string
          changed_by_id: string | null
          is_on: boolean
        }
        Insert: {
          agent: string
          changed_at?: string
          changed_by_id?: string | null
          is_on?: boolean
        }
        Update: {
          agent?: string
          changed_at?: string
          changed_by_id?: string | null
          is_on?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "agent_switches_changed_by_id_fkey"
            columns: ["changed_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_tools: {
        Row: {
          changed_at: string
          changed_by_id: string | null
          max_per_stay: number | null
          mode: Database["public"]["Enums"]["agent_tool_mode"]
          tool: string
        }
        Insert: {
          changed_at?: string
          changed_by_id?: string | null
          max_per_stay?: number | null
          mode?: Database["public"]["Enums"]["agent_tool_mode"]
          tool: string
        }
        Update: {
          changed_at?: string
          changed_by_id?: string | null
          max_per_stay?: number | null
          mode?: Database["public"]["Enums"]["agent_tool_mode"]
          tool?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_tools_changed_by_id_fkey"
            columns: ["changed_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_voices: {
        Row: {
          body: string
          created_at: string
          id: string
          replaces_id: string | null
          written_by_id: string | null
        }
        Insert: {
          body: string
          created_at?: string
          id?: string
          replaces_id?: string | null
          written_by_id?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          replaces_id?: string | null
          written_by_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_voices_replaces_id_fkey"
            columns: ["replaces_id"]
            isOneToOne: true
            referencedRelation: "agent_voices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_voices_written_by_id_fkey"
            columns: ["written_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      building_contacts: {
        Row: {
          email: string
          emergency_phone: string | null
          name: string
          place_resource_id: string
        }
        Insert: {
          email: string
          emergency_phone?: string | null
          name: string
          place_resource_id: string
        }
        Update: {
          email?: string
          emergency_phone?: string | null
          name?: string
          place_resource_id?: string
        }
        Relationships: []
      }
      building_emails: {
        Row: {
          answered_at: string | null
          body: string | null
          case_ids: string[]
          drafted_at: string
          facts: Json
          id: string
          job_id: string | null
          place_resource_id: string
          reply_back_on: string | null
          reply_company: string | null
          reply_name: string | null
          reply_note: string | null
          reply_status:
            | Database["public"]["Enums"]["building_reply_status"]
            | null
          sent_at: string | null
          sent_by_id: string | null
          status: Database["public"]["Enums"]["building_email_status"]
          subject: string | null
          to_address: string
          to_name: string
          token_expires_at: string | null
          token_hash: string | null
        }
        Insert: {
          answered_at?: string | null
          body?: string | null
          case_ids?: string[]
          drafted_at?: string
          facts: Json
          id?: string
          job_id?: string | null
          place_resource_id: string
          reply_back_on?: string | null
          reply_company?: string | null
          reply_name?: string | null
          reply_note?: string | null
          reply_status?:
            | Database["public"]["Enums"]["building_reply_status"]
            | null
          sent_at?: string | null
          sent_by_id?: string | null
          status?: Database["public"]["Enums"]["building_email_status"]
          subject?: string | null
          to_address: string
          to_name: string
          token_expires_at?: string | null
          token_hash?: string | null
        }
        Update: {
          answered_at?: string | null
          body?: string | null
          case_ids?: string[]
          drafted_at?: string
          facts?: Json
          id?: string
          job_id?: string | null
          place_resource_id?: string
          reply_back_on?: string | null
          reply_company?: string | null
          reply_name?: string | null
          reply_note?: string | null
          reply_status?:
            | Database["public"]["Enums"]["building_reply_status"]
            | null
          sent_at?: string | null
          sent_by_id?: string | null
          status?: Database["public"]["Enums"]["building_email_status"]
          subject?: string | null
          to_address?: string
          to_name?: string
          token_expires_at?: string | null
          token_hash?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "building_emails_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "building_emails_sent_by_id_fkey"
            columns: ["sent_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      call_lines: {
        Row: {
          at: string
          call_id: string
          english: string | null
          event_id: string
          for_guest: string | null
          id: string
          said: string
          speaker: string
        }
        Insert: {
          at: string
          call_id: string
          english?: string | null
          event_id: string
          for_guest?: string | null
          id?: string
          said: string
          speaker: string
        }
        Update: {
          at?: string
          call_id?: string
          english?: string | null
          event_id?: string
          for_guest?: string | null
          id?: string
          said?: string
          speaker?: string
        }
        Relationships: [
          {
            foreignKeyName: "call_lines_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: false
            referencedRelation: "calls"
            referencedColumns: ["id"]
          },
        ]
      }
      calls: {
        Row: {
          answered_at: string | null
          case_id: string
          colleague_id: string | null
          ended_at: string | null
          guest_language: string
          id: string
          rang_at: string
          reservation_resource_id: string
          room: string | null
          routed_to_id: string | null
          status: Database["public"]["Enums"]["call_status"]
          summary: string | null
          voice_mode: string
        }
        Insert: {
          answered_at?: string | null
          case_id: string
          colleague_id?: string | null
          ended_at?: string | null
          guest_language?: string
          id?: string
          rang_at: string
          reservation_resource_id: string
          room?: string | null
          routed_to_id?: string | null
          status?: Database["public"]["Enums"]["call_status"]
          summary?: string | null
          voice_mode?: string
        }
        Update: {
          answered_at?: string | null
          case_id?: string
          colleague_id?: string | null
          ended_at?: string | null
          guest_language?: string
          id?: string
          rang_at?: string
          reservation_resource_id?: string
          room?: string | null
          routed_to_id?: string | null
          status?: Database["public"]["Enums"]["call_status"]
          summary?: string | null
          voice_mode?: string
        }
        Relationships: [
          {
            foreignKeyName: "calls_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_colleague_id_fkey"
            columns: ["colleague_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_reservation_resource_id_fkey"
            columns: ["reservation_resource_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["resource_id"]
          },
          {
            foreignKeyName: "calls_routed_to_id_fkey"
            columns: ["routed_to_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      case_jobs: {
        Row: {
          case_id: string
          created_at: string
          job_id: string
        }
        Insert: {
          case_id: string
          created_at?: string
          job_id: string
        }
        Update: {
          case_id?: string
          created_at?: string
          job_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "case_jobs_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "case_jobs_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      cases: {
        Row: {
          agent_level: Database["public"]["Enums"]["agent_level"] | null
          agent_paused_at: string | null
          agent_paused_by_id: string | null
          created_at: string
          guest_confirmed_at: string | null
          guest_title: string | null
          handover_note: string | null
          id: string
          needs_you_reason:
            | Database["public"]["Enums"]["needs_you_reason"]
            | null
          reservation_resource_id: string | null
          resolved_at: string | null
          rule_id: string | null
          status: Database["public"]["Enums"]["case_status"]
          taken_over_at: string | null
          taken_over_by_id: string | null
          title: string
          updated_at: string
          urgency: Database["public"]["Enums"]["urgency"]
        }
        Insert: {
          agent_level?: Database["public"]["Enums"]["agent_level"] | null
          agent_paused_at?: string | null
          agent_paused_by_id?: string | null
          created_at?: string
          guest_confirmed_at?: string | null
          guest_title?: string | null
          handover_note?: string | null
          id?: string
          needs_you_reason?:
            | Database["public"]["Enums"]["needs_you_reason"]
            | null
          reservation_resource_id?: string | null
          resolved_at?: string | null
          rule_id?: string | null
          status?: Database["public"]["Enums"]["case_status"]
          taken_over_at?: string | null
          taken_over_by_id?: string | null
          title: string
          updated_at?: string
          urgency: Database["public"]["Enums"]["urgency"]
        }
        Update: {
          agent_level?: Database["public"]["Enums"]["agent_level"] | null
          agent_paused_at?: string | null
          agent_paused_by_id?: string | null
          created_at?: string
          guest_confirmed_at?: string | null
          guest_title?: string | null
          handover_note?: string | null
          id?: string
          needs_you_reason?:
            | Database["public"]["Enums"]["needs_you_reason"]
            | null
          reservation_resource_id?: string | null
          resolved_at?: string | null
          rule_id?: string | null
          status?: Database["public"]["Enums"]["case_status"]
          taken_over_at?: string | null
          taken_over_by_id?: string | null
          title?: string
          updated_at?: string
          urgency?: Database["public"]["Enums"]["urgency"]
        }
        Relationships: [
          {
            foreignKeyName: "cases_agent_paused_by_id_fkey"
            columns: ["agent_paused_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cases_reservation_resource_id_fkey"
            columns: ["reservation_resource_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["resource_id"]
          },
          {
            foreignKeyName: "cases_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cases_taken_over_by_id_fkey"
            columns: ["taken_over_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      cleaning_and_repairs: {
        Row: {
          department: string
          doc: Json
          job_id: number
          reservation_resource_id: string | null
          scheduled_date: string | null
          status: string
          unit_resource_id: string
        }
        Insert: {
          department: string
          doc: Json
          job_id: number
          reservation_resource_id?: string | null
          scheduled_date?: string | null
          status: string
          unit_resource_id: string
        }
        Update: {
          department?: string
          doc?: Json
          job_id?: number
          reservation_resource_id?: string | null
          scheduled_date?: string | null
          status?: string
          unit_resource_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cleaning_and_repairs_reservation_resource_id_fkey"
            columns: ["reservation_resource_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["resource_id"]
          },
          {
            foreignKeyName: "cleaning_and_repairs_unit_resource_id_fkey"
            columns: ["unit_resource_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["resource_id"]
          },
        ]
      }
      compensation_requests: {
        Row: {
          amount_eur: number | null
          asked_by_id: string | null
          asked_by_kind: Database["public"]["Enums"]["actor_kind"]
          asked_eur: number | null
          asked_percent: number | null
          asks: string
          case_id: string
          core_function: boolean
          created_at: string
          decided_at: string | null
          decided_by_id: string | null
          fixed_at: string | null
          id: string
          kind: Database["public"]["Enums"]["compensation_kind"] | null
          message: string | null
          money_item_id: string | null
          nights_affected: number
          option_id: string | null
          our_miss: string | null
          problem: string
          reason: Database["public"]["Enums"]["compensation_reason"]
          reservation_resource_id: string
          status: Database["public"]["Enums"]["compensation_status"]
        }
        Insert: {
          amount_eur?: number | null
          asked_by_id?: string | null
          asked_by_kind: Database["public"]["Enums"]["actor_kind"]
          asked_eur?: number | null
          asked_percent?: number | null
          asks: string
          case_id: string
          core_function: boolean
          created_at?: string
          decided_at?: string | null
          decided_by_id?: string | null
          fixed_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["compensation_kind"] | null
          message?: string | null
          money_item_id?: string | null
          nights_affected: number
          option_id?: string | null
          our_miss?: string | null
          problem: string
          reason: Database["public"]["Enums"]["compensation_reason"]
          reservation_resource_id: string
          status?: Database["public"]["Enums"]["compensation_status"]
        }
        Update: {
          amount_eur?: number | null
          asked_by_id?: string | null
          asked_by_kind?: Database["public"]["Enums"]["actor_kind"]
          asked_eur?: number | null
          asked_percent?: number | null
          asks?: string
          case_id?: string
          core_function?: boolean
          created_at?: string
          decided_at?: string | null
          decided_by_id?: string | null
          fixed_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["compensation_kind"] | null
          message?: string | null
          money_item_id?: string | null
          nights_affected?: number
          option_id?: string | null
          our_miss?: string | null
          problem?: string
          reason?: Database["public"]["Enums"]["compensation_reason"]
          reservation_resource_id?: string
          status?: Database["public"]["Enums"]["compensation_status"]
        }
        Relationships: [
          {
            foreignKeyName: "compensation_requests_asked_by_id_fkey"
            columns: ["asked_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compensation_requests_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compensation_requests_decided_by_id_fkey"
            columns: ["decided_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compensation_requests_money_item_id_fkey"
            columns: ["money_item_id"]
            isOneToOne: false
            referencedRelation: "money_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compensation_requests_reservation_resource_id_fkey"
            columns: ["reservation_resource_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["resource_id"]
          },
        ]
      }
      conversations: {
        Row: {
          doc: Json
          has_unread_messages: boolean
          id: string
          latest_activity_at: string
          reservation_resource_id: string
          type: string
        }
        Insert: {
          doc: Json
          has_unread_messages: boolean
          id: string
          latest_activity_at: string
          reservation_resource_id: string
          type: string
        }
        Update: {
          doc?: Json
          has_unread_messages?: boolean
          id?: string
          latest_activity_at?: string
          reservation_resource_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_reservation_resource_id_fkey"
            columns: ["reservation_resource_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["resource_id"]
          },
        ]
      }
      emails: {
        Row: {
          doc: Json
          id: string
          mailbox: string
          received_at: string
          subject: string
        }
        Insert: {
          doc: Json
          id: string
          mailbox: string
          received_at: string
          subject: string
        }
        Update: {
          doc?: Json
          id?: string
          mailbox?: string
          received_at?: string
          subject?: string
        }
        Relationships: []
      }
      events: {
        Row: {
          actor_kind: Database["public"]["Enums"]["actor_kind"]
          actor_person_id: string | null
          case_id: string | null
          data: Json
          guest_line: string | null
          id: number
          job_id: string | null
          kind: string
          occurred_at: string
          rule_id: string | null
          summary: string
          visibility: Database["public"]["Enums"]["visibility"]
          why: string | null
        }
        Insert: {
          actor_kind: Database["public"]["Enums"]["actor_kind"]
          actor_person_id?: string | null
          case_id?: string | null
          data?: Json
          guest_line?: string | null
          id?: never
          job_id?: string | null
          kind: string
          occurred_at?: string
          rule_id?: string | null
          summary: string
          visibility?: Database["public"]["Enums"]["visibility"]
          why?: string | null
        }
        Update: {
          actor_kind?: Database["public"]["Enums"]["actor_kind"]
          actor_person_id?: string | null
          case_id?: string | null
          data?: Json
          guest_line?: string | null
          id?: never
          job_id?: string | null
          kind?: string
          occurred_at?: string
          rule_id?: string | null
          summary?: string
          visibility?: Database["public"]["Enums"]["visibility"]
          why?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "events_actor_person_id_fkey"
            columns: ["actor_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "rules"
            referencedColumns: ["id"]
          },
        ]
      }
      handled_events: {
        Row: {
          actor: string
          handled_at: string
          id: string
          outcome: Json | null
          type: string
        }
        Insert: {
          actor: string
          handled_at?: string
          id: string
          outcome?: Json | null
          type: string
        }
        Update: {
          actor?: string
          handled_at?: string
          id?: string
          outcome?: Json | null
          type?: string
        }
        Relationships: []
      }
      job_members: {
        Row: {
          created_at: string
          job_id: string
          person_id: string
        }
        Insert: {
          created_at?: string
          job_id: string
          person_id: string
        }
        Update: {
          created_at?: string
          job_id?: string
          person_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_members_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_members_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      jobs: {
        Row: {
          booked_for: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          checked_at: string | null
          checked_by_id: string | null
          created_at: string
          decided_at: string | null
          decided_by_id: string | null
          decision: string | null
          decision_options: Json | null
          details: string | null
          dispatched_to_id: string | null
          due_at: string
          follows_job_id: string | null
          handed_to_id: string
          held_by_id: string | null
          id: string
          kind: Database["public"]["Enums"]["job_kind"]
          outcome: Database["public"]["Enums"]["job_outcome"] | null
          owner_call_asked_at: string | null
          owner_choice: string | null
          owner_consent: Database["public"]["Enums"]["owner_consent"] | null
          owner_consent_at: string | null
          owner_signed_as: string | null
          planned_for: string | null
          property_resource_id: string | null
          report: string | null
          reported_at: string | null
          reservation_resource_id: string | null
          scope: Database["public"]["Enums"]["job_scope"]
          stage: Database["public"]["Enums"]["job_stage"] | null
          status: Database["public"]["Enums"]["job_status"]
          title: string
          unit_resource_id: string | null
          updated_at: string
          urgency: Database["public"]["Enums"]["urgency"]
          waiting_for: Database["public"]["Enums"]["job_waiting_for"] | null
        }
        Insert: {
          booked_for?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          checked_at?: string | null
          checked_by_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by_id?: string | null
          decision?: string | null
          decision_options?: Json | null
          details?: string | null
          dispatched_to_id?: string | null
          due_at: string
          follows_job_id?: string | null
          handed_to_id: string
          held_by_id?: string | null
          id?: string
          kind: Database["public"]["Enums"]["job_kind"]
          outcome?: Database["public"]["Enums"]["job_outcome"] | null
          owner_call_asked_at?: string | null
          owner_choice?: string | null
          owner_consent?: Database["public"]["Enums"]["owner_consent"] | null
          owner_consent_at?: string | null
          owner_signed_as?: string | null
          planned_for?: string | null
          property_resource_id?: string | null
          report?: string | null
          reported_at?: string | null
          reservation_resource_id?: string | null
          scope: Database["public"]["Enums"]["job_scope"]
          stage?: Database["public"]["Enums"]["job_stage"] | null
          status?: Database["public"]["Enums"]["job_status"]
          title: string
          unit_resource_id?: string | null
          updated_at?: string
          urgency: Database["public"]["Enums"]["urgency"]
          waiting_for?: Database["public"]["Enums"]["job_waiting_for"] | null
        }
        Update: {
          booked_for?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          checked_at?: string | null
          checked_by_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by_id?: string | null
          decision?: string | null
          decision_options?: Json | null
          details?: string | null
          dispatched_to_id?: string | null
          due_at?: string
          follows_job_id?: string | null
          handed_to_id?: string
          held_by_id?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["job_kind"]
          outcome?: Database["public"]["Enums"]["job_outcome"] | null
          owner_call_asked_at?: string | null
          owner_choice?: string | null
          owner_consent?: Database["public"]["Enums"]["owner_consent"] | null
          owner_consent_at?: string | null
          owner_signed_as?: string | null
          planned_for?: string | null
          property_resource_id?: string | null
          report?: string | null
          reported_at?: string | null
          reservation_resource_id?: string | null
          scope?: Database["public"]["Enums"]["job_scope"]
          stage?: Database["public"]["Enums"]["job_stage"] | null
          status?: Database["public"]["Enums"]["job_status"]
          title?: string
          unit_resource_id?: string | null
          updated_at?: string
          urgency?: Database["public"]["Enums"]["urgency"]
          waiting_for?: Database["public"]["Enums"]["job_waiting_for"] | null
        }
        Relationships: [
          {
            foreignKeyName: "jobs_checked_by_id_fkey"
            columns: ["checked_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_decided_by_id_fkey"
            columns: ["decided_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_dispatched_to_id_fkey"
            columns: ["dispatched_to_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_follows_job_id_fkey"
            columns: ["follows_job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_handed_to_id_fkey"
            columns: ["handed_to_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_held_by_id_fkey"
            columns: ["held_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_property_resource_id_fkey"
            columns: ["property_resource_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["resource_id"]
          },
          {
            foreignKeyName: "jobs_reservation_resource_id_fkey"
            columns: ["reservation_resource_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["resource_id"]
          },
          {
            foreignKeyName: "jobs_unit_resource_id_fkey"
            columns: ["unit_resource_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["resource_id"]
          },
        ]
      }
      knowledge: {
        Row: {
          ai_eligible: boolean
          doc: Json
          resource_id: string
          status: string
          title: string
        }
        Insert: {
          ai_eligible: boolean
          doc: Json
          resource_id: string
          status: string
          title: string
        }
        Update: {
          ai_eligible?: boolean
          doc?: Json
          resource_id?: string
          status?: string
          title?: string
        }
        Relationships: []
      }
      lock_log: {
        Row: {
          battery: number | null
          id: number
          lock_id: string
          occurred_at: string
          report: string
          reservation_resource_id: string | null
        }
        Insert: {
          battery?: number | null
          id?: never
          lock_id: string
          occurred_at: string
          report: string
          reservation_resource_id?: string | null
        }
        Update: {
          battery?: number | null
          id?: never
          lock_id?: string
          occurred_at?: string
          report?: string
          reservation_resource_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lock_log_lock_id_fkey"
            columns: ["lock_id"]
            isOneToOne: false
            referencedRelation: "smart_locks"
            referencedColumns: ["resource_id"]
          },
          {
            foreignKeyName: "lock_log_reservation_resource_id_fkey"
            columns: ["reservation_resource_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["resource_id"]
          },
        ]
      }
      messages: {
        Row: {
          author_kind: Database["public"]["Enums"]["actor_kind"]
          author_name: string | null
          author_person_id: string | null
          body: string
          case_id: string | null
          channel: Database["public"]["Enums"]["message_channel"]
          created_at: string
          draft_id: string | null
          draft_status: Database["public"]["Enums"]["draft_status"] | null
          id: string
          photo_paths: string[]
          reservation_resource_id: string
          visibility: Database["public"]["Enums"]["visibility"]
        }
        Insert: {
          author_kind: Database["public"]["Enums"]["actor_kind"]
          author_name?: string | null
          author_person_id?: string | null
          body: string
          case_id?: string | null
          channel?: Database["public"]["Enums"]["message_channel"]
          created_at?: string
          draft_id?: string | null
          draft_status?: Database["public"]["Enums"]["draft_status"] | null
          id?: string
          photo_paths?: string[]
          reservation_resource_id: string
          visibility?: Database["public"]["Enums"]["visibility"]
        }
        Update: {
          author_kind?: Database["public"]["Enums"]["actor_kind"]
          author_name?: string | null
          author_person_id?: string | null
          body?: string
          case_id?: string | null
          channel?: Database["public"]["Enums"]["message_channel"]
          created_at?: string
          draft_id?: string | null
          draft_status?: Database["public"]["Enums"]["draft_status"] | null
          id?: string
          photo_paths?: string[]
          reservation_resource_id?: string
          visibility?: Database["public"]["Enums"]["visibility"]
        }
        Relationships: [
          {
            foreignKeyName: "messages_author_person_id_fkey"
            columns: ["author_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_case_id_reservation_resource_id_fkey"
            columns: ["case_id", "reservation_resource_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "reservation_resource_id"]
          },
          {
            foreignKeyName: "messages_draft_id_fkey"
            columns: ["draft_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_reservation_resource_id_fkey"
            columns: ["reservation_resource_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["resource_id"]
          },
        ]
      }
      money_items: {
        Row: {
          amount_eur: number
          case_id: string | null
          company: string | null
          created_at: string
          details: string | null
          done_at: string | null
          done_by_id: string | null
          done_note: string | null
          due_on: string | null
          id: string
          job_id: string | null
          kind: Database["public"]["Enums"]["money_kind"]
          photo_paths: string[]
          reason: string
          requested_by_id: string | null
          reservation_resource_id: string
          source_key: string | null
          status: Database["public"]["Enums"]["money_status"]
        }
        Insert: {
          amount_eur: number
          case_id?: string | null
          company?: string | null
          created_at?: string
          details?: string | null
          done_at?: string | null
          done_by_id?: string | null
          done_note?: string | null
          due_on?: string | null
          id?: string
          job_id?: string | null
          kind: Database["public"]["Enums"]["money_kind"]
          photo_paths?: string[]
          reason: string
          requested_by_id?: string | null
          reservation_resource_id: string
          source_key?: string | null
          status?: Database["public"]["Enums"]["money_status"]
        }
        Update: {
          amount_eur?: number
          case_id?: string | null
          company?: string | null
          created_at?: string
          details?: string | null
          done_at?: string | null
          done_by_id?: string | null
          done_note?: string | null
          due_on?: string | null
          id?: string
          job_id?: string | null
          kind?: Database["public"]["Enums"]["money_kind"]
          photo_paths?: string[]
          reason?: string
          requested_by_id?: string | null
          reservation_resource_id?: string
          source_key?: string | null
          status?: Database["public"]["Enums"]["money_status"]
        }
        Relationships: [
          {
            foreignKeyName: "money_items_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "money_items_done_by_id_fkey"
            columns: ["done_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "money_items_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "money_items_requested_by_id_fkey"
            columns: ["requested_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "money_items_reservation_resource_id_fkey"
            columns: ["reservation_resource_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["resource_id"]
          },
        ]
      }
      notifications: {
        Row: {
          attempts: number
          body: string
          case_id: string | null
          channel: Database["public"]["Enums"]["notification_channel"]
          created_at: string
          dedupe_key: string | null
          id: string
          job_id: string | null
          last_error: string | null
          sent_at: string | null
          status: Database["public"]["Enums"]["notification_status"]
          subject: string | null
          to_address: string
          to_person_id: string | null
          updated_at: string
        }
        Insert: {
          attempts?: number
          body: string
          case_id?: string | null
          channel: Database["public"]["Enums"]["notification_channel"]
          created_at?: string
          dedupe_key?: string | null
          id?: string
          job_id?: string | null
          last_error?: string | null
          sent_at?: string | null
          status?: Database["public"]["Enums"]["notification_status"]
          subject?: string | null
          to_address: string
          to_person_id?: string | null
          updated_at?: string
        }
        Update: {
          attempts?: number
          body?: string
          case_id?: string | null
          channel?: Database["public"]["Enums"]["notification_channel"]
          created_at?: string
          dedupe_key?: string | null
          id?: string
          job_id?: string | null
          last_error?: string | null
          sent_at?: string | null
          status?: Database["public"]["Enums"]["notification_status"]
          subject?: string | null
          to_address?: string
          to_person_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_to_person_id_fkey"
            columns: ["to_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      offers: {
        Row: {
          amount_eur: number | null
          answer_by: string
          answered_at: string | null
          case_id: string
          created_at: string
          details: string
          downgrade: string | null
          id: string
          job_id: string
          kind: Database["public"]["Enums"]["offer_kind"]
          nights_from: string
          nights_to: string
          option_id: string
          status: Database["public"]["Enums"]["offer_status"]
          title: string
          unit_resource_id: string | null
        }
        Insert: {
          amount_eur?: number | null
          answer_by: string
          answered_at?: string | null
          case_id: string
          created_at?: string
          details: string
          downgrade?: string | null
          id?: string
          job_id: string
          kind: Database["public"]["Enums"]["offer_kind"]
          nights_from: string
          nights_to: string
          option_id: string
          status?: Database["public"]["Enums"]["offer_status"]
          title: string
          unit_resource_id?: string | null
        }
        Update: {
          amount_eur?: number | null
          answer_by?: string
          answered_at?: string | null
          case_id?: string
          created_at?: string
          details?: string
          downgrade?: string | null
          id?: string
          job_id?: string
          kind?: Database["public"]["Enums"]["offer_kind"]
          nights_from?: string
          nights_to?: string
          option_id?: string
          status?: Database["public"]["Enums"]["offer_status"]
          title?: string
          unit_resource_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "offers_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offers_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offers_unit_resource_id_fkey"
            columns: ["unit_resource_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["resource_id"]
          },
        ]
      }
      parking_holds: {
        Row: {
          amount_eur: number
          booked_at: string | null
          case_id: string
          expires_at: string
          held_at: string
          id: string
          money_item_id: string | null
          nights_from: string
          nights_to: string
          released_at: string | null
          remind_at: string
          reminded_at: string | null
          reservation_resource_id: string
          space: string
          status: Database["public"]["Enums"]["parking_status"]
          unit_resource_id: string
        }
        Insert: {
          amount_eur: number
          booked_at?: string | null
          case_id: string
          expires_at: string
          held_at: string
          id?: string
          money_item_id?: string | null
          nights_from: string
          nights_to: string
          released_at?: string | null
          remind_at: string
          reminded_at?: string | null
          reservation_resource_id: string
          space: string
          status?: Database["public"]["Enums"]["parking_status"]
          unit_resource_id: string
        }
        Update: {
          amount_eur?: number
          booked_at?: string | null
          case_id?: string
          expires_at?: string
          held_at?: string
          id?: string
          money_item_id?: string | null
          nights_from?: string
          nights_to?: string
          released_at?: string | null
          remind_at?: string
          reminded_at?: string | null
          reservation_resource_id?: string
          space?: string
          status?: Database["public"]["Enums"]["parking_status"]
          unit_resource_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "parking_holds_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parking_holds_money_item_id_fkey"
            columns: ["money_item_id"]
            isOneToOne: true
            referencedRelation: "money_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parking_holds_reservation_resource_id_fkey"
            columns: ["reservation_resource_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["resource_id"]
          },
          {
            foreignKeyName: "parking_holds_unit_resource_id_fkey"
            columns: ["unit_resource_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["resource_id"]
          },
        ]
      }
      people: {
        Row: {
          doc: Json
          id: string
          name: string
          parent_id: string | null
          status: string
          type: string
        }
        Insert: {
          doc: Json
          id: string
          name: string
          parent_id?: string | null
          status: string
          type: string
        }
        Update: {
          doc?: Json
          id?: string
          name?: string
          parent_id?: string | null
          status?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "people_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      properties: {
        Row: {
          doc: Json
          id_reference: string
          layer: string
          parent_pms_id: string | null
          pms_id: string
          resource_id: string
        }
        Insert: {
          doc: Json
          id_reference: string
          layer: string
          parent_pms_id?: string | null
          pms_id: string
          resource_id: string
        }
        Update: {
          doc?: Json
          id_reference?: string
          layer?: string
          parent_pms_id?: string | null
          pms_id?: string
          resource_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "properties_parent_pms_id_fkey"
            columns: ["parent_pms_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["pms_id"]
          },
        ]
      }
      reservations: {
        Row: {
          arrival_date: string
          channel_name: string
          channel_reservation_id: string
          departure_date: string
          doc: Json
          external_id: string
          guest_full_name: string
          guest_last_name: string
          lifecycle_state: string
          payment_state: string
          resource_id: string
          unit_resource_id: string
        }
        Insert: {
          arrival_date: string
          channel_name: string
          channel_reservation_id: string
          departure_date: string
          doc: Json
          external_id: string
          guest_full_name: string
          guest_last_name: string
          lifecycle_state: string
          payment_state: string
          resource_id: string
          unit_resource_id: string
        }
        Update: {
          arrival_date?: string
          channel_name?: string
          channel_reservation_id?: string
          departure_date?: string
          doc?: Json
          external_id?: string
          guest_full_name?: string
          guest_last_name?: string
          lifecycle_state?: string
          payment_state?: string
          resource_id?: string
          unit_resource_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reservations_unit_resource_id_fkey"
            columns: ["unit_resource_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["resource_id"]
          },
        ]
      }
      rules: {
        Row: {
          agent_does: string
          applies_when: string
          category: Database["public"]["Enums"]["rule_category"]
          created_at: string
          hand_to_person: string | null
          id: string
          source: Database["public"]["Enums"]["rule_source"]
          status: Database["public"]["Enums"]["rule_status"]
          tell_guest: string | null
          times_used: number
          title: string
          updated_at: string
        }
        Insert: {
          agent_does: string
          applies_when: string
          category: Database["public"]["Enums"]["rule_category"]
          created_at?: string
          hand_to_person?: string | null
          id?: string
          source?: Database["public"]["Enums"]["rule_source"]
          status?: Database["public"]["Enums"]["rule_status"]
          tell_guest?: string | null
          times_used?: number
          title: string
          updated_at?: string
        }
        Update: {
          agent_does?: string
          applies_when?: string
          category?: Database["public"]["Enums"]["rule_category"]
          created_at?: string
          hand_to_person?: string | null
          id?: string
          source?: Database["public"]["Enums"]["rule_source"]
          status?: Database["public"]["Enums"]["rule_status"]
          tell_guest?: string | null
          times_used?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      shift_handover_cases: {
        Row: {
          case_id: string
          confirmed_at: string | null
          confirmed_by_id: string | null
          handover_id: string
          line: string
          mark: string
        }
        Insert: {
          case_id: string
          confirmed_at?: string | null
          confirmed_by_id?: string | null
          handover_id: string
          line: string
          mark: string
        }
        Update: {
          case_id?: string
          confirmed_at?: string | null
          confirmed_by_id?: string | null
          handover_id?: string
          line?: string
          mark?: string
        }
        Relationships: [
          {
            foreignKeyName: "shift_handover_cases_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_handover_cases_confirmed_by_id_fkey"
            columns: ["confirmed_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_handover_cases_handover_id_fkey"
            columns: ["handover_id"]
            isOneToOne: false
            referencedRelation: "shift_handovers"
            referencedColumns: ["id"]
          },
        ]
      }
      shift_handovers: {
        Row: {
          from_id: string
          handed_at: string
          id: string
          log: Json
          shift_start: string
          to_id: string
        }
        Insert: {
          from_id: string
          handed_at: string
          id?: string
          log?: Json
          shift_start: string
          to_id: string
        }
        Update: {
          from_id?: string
          handed_at?: string
          id?: string
          log?: Json
          shift_start?: string
          to_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shift_handovers_from_id_fkey"
            columns: ["from_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_handovers_to_id_fkey"
            columns: ["to_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      smart_locks: {
        Row: {
          battery_level: number | null
          doc: Json
          name: string
          provider: string
          resource_id: string
          status: string
        }
        Insert: {
          battery_level?: number | null
          doc: Json
          name: string
          provider: string
          resource_id: string
          status: string
        }
        Update: {
          battery_level?: number | null
          doc?: Json
          name?: string
          provider?: string
          resource_id?: string
          status?: string
        }
        Relationships: []
      }
      units: {
        Row: {
          doc: Json
          id_reference: string
          name: string
          parent_pms_id: string
          pms_id: string
          resource_id: string
        }
        Insert: {
          doc: Json
          id_reference: string
          name: string
          parent_pms_id: string
          pms_id: string
          resource_id: string
        }
        Update: {
          doc?: Json
          id_reference?: string
          name?: string
          parent_pms_id?: string
          pms_id?: string
          resource_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "units_parent_pms_id_fkey"
            columns: ["parent_pms_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["pms_id"]
          },
        ]
      }
      workflow_runs: {
        Row: {
          case_id: string
          current_step_id: string | null
          finished_at: string | null
          id: string
          started_at: string
          status: Database["public"]["Enums"]["workflow_run_status"]
          steps: Json
          updated_at: string
          version_id: string
          waiting_until: string | null
          workflow_id: string
        }
        Insert: {
          case_id: string
          current_step_id?: string | null
          finished_at?: string | null
          id?: string
          started_at?: string
          status?: Database["public"]["Enums"]["workflow_run_status"]
          steps?: Json
          updated_at?: string
          version_id: string
          waiting_until?: string | null
          workflow_id: string
        }
        Update: {
          case_id?: string
          current_step_id?: string | null
          finished_at?: string | null
          id?: string
          started_at?: string
          status?: Database["public"]["Enums"]["workflow_run_status"]
          steps?: Json
          updated_at?: string
          version_id?: string
          waiting_until?: string | null
          workflow_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflow_runs_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_runs_version_id_workflow_id_fkey"
            columns: ["version_id", "workflow_id"]
            isOneToOne: false
            referencedRelation: "workflow_versions"
            referencedColumns: ["id", "workflow_id"]
          },
          {
            foreignKeyName: "workflow_runs_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: false
            referencedRelation: "workflows"
            referencedColumns: ["id"]
          },
        ]
      }
      workflow_versions: {
        Row: {
          created_at: string
          created_by_id: string | null
          drafted_from_case_id: string | null
          graph: Json
          id: string
          level: Database["public"]["Enums"]["agent_level"]
          limits: Json
          note: string | null
          number: number
          published_at: string | null
          published_by_id: string | null
          source: Database["public"]["Enums"]["workflow_source"]
          status: Database["public"]["Enums"]["workflow_status"]
          time_budget_seconds: number
          trigger: Json
          updated_at: string
          workflow_id: string
        }
        Insert: {
          created_at?: string
          created_by_id?: string | null
          drafted_from_case_id?: string | null
          graph: Json
          id?: string
          level?: Database["public"]["Enums"]["agent_level"]
          limits?: Json
          note?: string | null
          number: number
          published_at?: string | null
          published_by_id?: string | null
          source?: Database["public"]["Enums"]["workflow_source"]
          status?: Database["public"]["Enums"]["workflow_status"]
          time_budget_seconds?: number
          trigger: Json
          updated_at?: string
          workflow_id: string
        }
        Update: {
          created_at?: string
          created_by_id?: string | null
          drafted_from_case_id?: string | null
          graph?: Json
          id?: string
          level?: Database["public"]["Enums"]["agent_level"]
          limits?: Json
          note?: string | null
          number?: number
          published_at?: string | null
          published_by_id?: string | null
          source?: Database["public"]["Enums"]["workflow_source"]
          status?: Database["public"]["Enums"]["workflow_status"]
          time_budget_seconds?: number
          trigger?: Json
          updated_at?: string
          workflow_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflow_versions_created_by_id_fkey"
            columns: ["created_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_versions_drafted_from_case_id_fkey"
            columns: ["drafted_from_case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_versions_published_by_id_fkey"
            columns: ["published_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_versions_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: false
            referencedRelation: "workflows"
            referencedColumns: ["id"]
          },
        ]
      }
      workflows: {
        Row: {
          created_at: string
          id: string
          live_version_id: string | null
          name: string
          rule_id: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          live_version_id?: string | null
          name: string
          rule_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          live_version_id?: string | null
          name?: string
          rule_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflows_live_version"
            columns: ["live_version_id", "id"]
            isOneToOne: false
            referencedRelation: "workflow_versions"
            referencedColumns: ["id", "workflow_id"]
          },
          {
            foreignKeyName: "workflows_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "rules"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      central_ops_extension_asks: {
        Args: never
        Returns: {
          at: string
          case_id: string
          reservation_id: string
          summary: string
          until: string
        }[]
      }
      guest_requests: {
        Args: never
        Returns: {
          created_at: string
          guest_confirmed_at: string
          guest_title: string
          id: string
          resolved_at: string
          status: Database["public"]["Enums"]["case_status"]
        }[]
      }
      owner_flats: {
        Args: never
        Returns: {
          bedrooms: number
          listing_id: string
          max_guests: number
          name: string
          unit_id: string
        }[]
      }
      owner_month: {
        Args: { day: string }
        Returns: {
          flats: number
          occupancy_pct: number
          repairs: number
          repairs_needing_ok: number
        }[]
      }
      owner_profile: {
        Args: never
        Returns: {
          company: string
          contact_name: string
          contact_phone: string
        }[]
      }
      owner_requests: {
        Args: never
        Returns: {
          asked_at: string
          call_asked_at: string
          case_id: string
          choice: string
          consent: Database["public"]["Enums"]["owner_consent"]
          decision: string
          details: string
          earlier: Json
          flat: string
          guests_now: Json
          job_id: string
          open: boolean
          options: Json
          signed_as: string
          technician: string
          title: string
        }[]
      }
      owner_updates: {
        Args: never
        Returns: {
          created_at: string
          job_id: string
          kind: Database["public"]["Enums"]["job_kind"]
          place: string
          report: string
          reported_at: string
          status: Database["public"]["Enums"]["job_status"]
          title: string
        }[]
      }
    }
    Enums: {
      actor_kind:
        | "guest"
        | "agent"
        | "colleague"
        | "partner"
        | "system"
        | "owner"
      agent_level: "fast" | "balanced" | "careful"
      agent_tool_mode: "on" | "ask" | "off"
      building_email_status: "draft" | "sent" | "answered"
      building_reply_status:
        | "on_it_today"
        | "planned"
        | "not_the_building"
        | "back_on"
      call_status: "ringing" | "live" | "ended"
      case_status: "needs_you" | "in_progress" | "waiting_on_guest" | "resolved"
      compensation_kind: "refund" | "voucher"
      compensation_reason:
        | "promise_not_kept"
        | "left_flat"
        | "asks_back"
        | "after_fix"
      compensation_status: "waiting" | "decided"
      draft_status: "open" | "sent" | "dismissed"
      held_action_status: "held" | "approved" | "dismissed"
      job_kind: "repair" | "check" | "cleaning" | "bring_item" | "move"
      job_outcome:
        | "fixed_on_site"
        | "needs_technician"
        | "needs_owner_ok"
        | "needs_move"
      job_scope: "reservation" | "unit" | "multi_unit"
      job_stage: "accepted" | "en_route" | "on_site" | "in_progress" | "done"
      job_status: "to_do" | "in_progress" | "waiting" | "done" | "cancelled"
      job_waiting_for:
        | "decision"
        | "owner_consent"
        | "parts"
        | "building_management"
        | "guest"
      message_channel: "chat" | "voice" | "phone" | "sms" | "email"
      money_kind: "payment" | "refund" | "deposit_claim" | "invoice"
      money_status: "open" | "done"
      needs_you_reason:
        | "guest_asked"
        | "agent_unsure"
        | "rule"
        | "unverified_contact"
        | "agent_off"
      notification_channel: "sms" | "email"
      notification_status: "pending" | "sent" | "failed"
      offer_kind: "move" | "hotel" | "refund"
      offer_status: "open" | "accepted" | "declined" | "expired" | "withdrawn"
      owner_consent: "asked" | "given" | "refused"
      parking_status: "held" | "booked" | "released"
      rule_category:
        | "access"
        | "building"
        | "cleaning"
        | "compensation"
        | "move"
        | "repair"
        | "stay"
      rule_source: "written" | "learned"
      rule_status: "active" | "draft" | "waiting_for_approval"
      urgency: "urgent" | "high" | "medium" | "low"
      visibility: "guest" | "internal"
      workflow_run_status:
        | "running"
        | "resolved"
        | "handed_to_person"
        | "stopped"
      workflow_source: "written" | "drafted_by_agent"
      workflow_status: "draft" | "published" | "waiting_for_approval"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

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
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      actor_kind: ["guest", "agent", "colleague", "partner", "system", "owner"],
      agent_level: ["fast", "balanced", "careful"],
      agent_tool_mode: ["on", "ask", "off"],
      building_email_status: ["draft", "sent", "answered"],
      building_reply_status: [
        "on_it_today",
        "planned",
        "not_the_building",
        "back_on",
      ],
      call_status: ["ringing", "live", "ended"],
      case_status: ["needs_you", "in_progress", "waiting_on_guest", "resolved"],
      compensation_kind: ["refund", "voucher"],
      compensation_reason: [
        "promise_not_kept",
        "left_flat",
        "asks_back",
        "after_fix",
      ],
      compensation_status: ["waiting", "decided"],
      draft_status: ["open", "sent", "dismissed"],
      held_action_status: ["held", "approved", "dismissed"],
      job_kind: ["repair", "check", "cleaning", "bring_item", "move"],
      job_outcome: [
        "fixed_on_site",
        "needs_technician",
        "needs_owner_ok",
        "needs_move",
      ],
      job_scope: ["reservation", "unit", "multi_unit"],
      job_stage: ["accepted", "en_route", "on_site", "in_progress", "done"],
      job_status: ["to_do", "in_progress", "waiting", "done", "cancelled"],
      job_waiting_for: [
        "decision",
        "owner_consent",
        "parts",
        "building_management",
        "guest",
      ],
      message_channel: ["chat", "voice", "phone", "sms", "email"],
      money_kind: ["payment", "refund", "deposit_claim", "invoice"],
      money_status: ["open", "done"],
      needs_you_reason: [
        "guest_asked",
        "agent_unsure",
        "rule",
        "unverified_contact",
        "agent_off",
      ],
      notification_channel: ["sms", "email"],
      notification_status: ["pending", "sent", "failed"],
      offer_kind: ["move", "hotel", "refund"],
      offer_status: ["open", "accepted", "declined", "expired", "withdrawn"],
      owner_consent: ["asked", "given", "refused"],
      parking_status: ["held", "booked", "released"],
      rule_category: [
        "access",
        "building",
        "cleaning",
        "compensation",
        "move",
        "repair",
        "stay",
      ],
      rule_source: ["written", "learned"],
      rule_status: ["active", "draft", "waiting_for_approval"],
      urgency: ["urgent", "high", "medium", "low"],
      visibility: ["guest", "internal"],
      workflow_run_status: [
        "running",
        "resolved",
        "handed_to_person",
        "stopped",
      ],
      workflow_source: ["written", "drafted_by_agent"],
      workflow_status: ["draft", "published", "waiting_for_approval"],
    },
  },
} as const

