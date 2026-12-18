\restrict dbmate

-- Dumped from database version 16.15
-- Dumped by pg_dump version 18.6

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: access_blocks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.access_blocks (
    id integer NOT NULL,
    kind character varying(16) NOT NULL,
    value character varying(128) NOT NULL,
    label character varying(128) DEFAULT ''::character varying NOT NULL,
    reason character varying(500) DEFAULT ''::character varying NOT NULL,
    expires_at timestamp without time zone,
    created_by integer,
    created_by_username character varying(64) DEFAULT ''::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    revoked_at timestamp without time zone,
    revoked_by_username character varying(64),
    CONSTRAINT access_blocks_kind_check CHECK (((kind)::text = ANY ((ARRAY['user'::character varying, 'ip'::character varying, 'device'::character varying])::text[])))
);


--
-- Name: access_blocks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.access_blocks_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: access_blocks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.access_blocks_id_seq OWNED BY public.access_blocks.id;


--
-- Name: action_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.action_logs (
    id integer NOT NULL,
    actor_user_id integer,
    actor_username character varying(64) NOT NULL,
    actor_role character varying(16) NOT NULL,
    action character varying(48) NOT NULL,
    target character varying(256) DEFAULT ''::character varying NOT NULL,
    details jsonb,
    ip character varying(64) DEFAULT ''::character varying,
    user_agent character varying(512) DEFAULT ''::character varying,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: action_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.action_logs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: action_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.action_logs_id_seq OWNED BY public.action_logs.id;


--
-- Name: app_access_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.app_access_codes (
    id integer NOT NULL,
    app character varying(32) NOT NULL,
    code character varying(64) NOT NULL,
    description character varying(256) DEFAULT ''::character varying NOT NULL,
    active boolean DEFAULT true NOT NULL,
    expires_at timestamp without time zone,
    max_uses integer,
    uses integer DEFAULT 0 NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    created_by character varying(64)
);


--
-- Name: app_access_codes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.app_access_codes_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: app_access_codes_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.app_access_codes_id_seq OWNED BY public.app_access_codes.id;


--
-- Name: app_activity_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.app_activity_logs (
    id integer NOT NULL,
    app character varying(32) NOT NULL,
    action character varying(16) NOT NULL,
    user_id integer,
    username character varying(64) NOT NULL,
    role character varying(16) NOT NULL,
    guest_code character varying(64),
    device_id character varying(128),
    ip character varying(64) DEFAULT ''::character varying NOT NULL,
    input text DEFAULT ''::text NOT NULL,
    guide character varying(64),
    exercise character varying(64),
    status_code integer NOT NULL,
    success boolean NOT NULL,
    correct boolean,
    row_count integer,
    duration_ms integer,
    error text,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: app_activity_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.app_activity_logs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: app_activity_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.app_activity_logs_id_seq OWNED BY public.app_activity_logs.id;


--
-- Name: app_admins; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.app_admins (
    app character varying(32) NOT NULL,
    user_id integer NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    created_by character varying(64)
);


--
-- Name: app_guest_usage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.app_guest_usage (
    app character varying(32) NOT NULL,
    guest_code character varying(64) NOT NULL,
    device_id character varying(128) NOT NULL,
    uses integer DEFAULT 0 NOT NULL,
    updated_at timestamp without time zone DEFAULT LOCALTIMESTAMP NOT NULL,
    CONSTRAINT app_guest_usage_uses_check CHECK ((uses >= 0))
);


--
-- Name: course_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.course_codes (
    id integer NOT NULL,
    course_id integer NOT NULL,
    code character varying(64) NOT NULL,
    description character varying(256) DEFAULT ''::character varying NOT NULL,
    active boolean DEFAULT true NOT NULL,
    expires_at timestamp without time zone,
    max_uses integer,
    uses integer DEFAULT 0 NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    created_by character varying(64)
);


--
-- Name: course_codes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.course_codes_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: course_codes_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.course_codes_id_seq OWNED BY public.course_codes.id;


--
-- Name: course_students; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.course_students (
    course_id integer NOT NULL,
    user_id integer NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    course_code_id integer
);


--
-- Name: course_teachers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.course_teachers (
    course_id integer NOT NULL,
    user_id integer NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: courses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.courses (
    id integer NOT NULL,
    name character varying(128) NOT NULL,
    short_name character varying(32) NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    year smallint NOT NULL,
    period character varying(16) NOT NULL,
    archived_at timestamp without time zone,
    CONSTRAINT courses_period_check CHECK (((period)::text = ANY ((ARRAY['anual'::character varying, '1c'::character varying, '2c'::character varying, '1t'::character varying, '2t'::character varying, '3t'::character varying, 'verano'::character varying, 'invierno'::character varying])::text[]))),
    CONSTRAINT courses_year_check CHECK (((year >= 2000) AND (year <= 2100)))
);


--
-- Name: courses_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.courses_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: courses_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.courses_id_seq OWNED BY public.courses.id;


--
-- Name: dbmate_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dbmate_migrations (
    version character varying NOT NULL
);


--
-- Name: email_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_tokens (
    id integer NOT NULL,
    user_id integer NOT NULL,
    purpose character varying(16) NOT NULL,
    token_hash character(64) NOT NULL,
    expires_at timestamp without time zone NOT NULL,
    used_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT email_tokens_purpose_check CHECK (((purpose)::text = ANY ((ARRAY['verify'::character varying, 'reset'::character varying])::text[])))
);


--
-- Name: email_tokens_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.email_tokens_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: email_tokens_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.email_tokens_id_seq OWNED BY public.email_tokens.id;


--
-- Name: execution_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.execution_logs (
    id integer NOT NULL,
    user_id integer,
    username character varying(64) NOT NULL,
    role character varying(16) NOT NULL,
    guest_code_id integer,
    guest_code character varying(64),
    device_id character varying(128),
    file_path character varying(512) NOT NULL,
    source_code text DEFAULT ''::text NOT NULL,
    compiler_status character varying(16) DEFAULT 'compiling'::character varying NOT NULL,
    compiler_output text,
    error_count integer DEFAULT 0 NOT NULL,
    warning_count integer DEFAULT 0 NOT NULL,
    end_reason character varying(32),
    exit_code integer,
    duration_ms integer,
    ip character varying(64) DEFAULT ''::character varying,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    finished_at timestamp without time zone
);


--
-- Name: execution_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.execution_logs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: execution_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.execution_logs_id_seq OWNED BY public.execution_logs.id;


--
-- Name: files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.files (
    id integer NOT NULL,
    user_id integer NOT NULL,
    path character varying(512) NOT NULL,
    content text DEFAULT ''::text,
    is_folder boolean DEFAULT false,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: files_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.files_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: files_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.files_id_seq OWNED BY public.files.id;


--
-- Name: guest_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.guest_codes (
    id integer NOT NULL,
    code character varying(64) NOT NULL,
    description character varying(256) DEFAULT ''::character varying NOT NULL,
    active boolean DEFAULT true NOT NULL,
    expires_at timestamp without time zone,
    max_uses integer DEFAULT 100 NOT NULL,
    used_count integer DEFAULT 0 NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    app character varying(32) DEFAULT 'ide'::character varying NOT NULL
);


--
-- Name: guest_codes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.guest_codes_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: guest_codes_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.guest_codes_id_seq OWNED BY public.guest_codes.id;


--
-- Name: guest_device_claims; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.guest_device_claims (
    id integer NOT NULL,
    guest_code_id integer NOT NULL,
    device_id character varying(128) NOT NULL,
    user_id integer,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: guest_device_claims_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.guest_device_claims_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: guest_device_claims_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.guest_device_claims_id_seq OWNED BY public.guest_device_claims.id;


--
-- Name: login_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.login_history (
    id integer NOT NULL,
    user_id integer,
    username character varying(64) NOT NULL,
    ip character varying(64) DEFAULT ''::character varying,
    user_agent character varying(512) DEFAULT ''::character varying,
    success integer DEFAULT 1 NOT NULL,
    login_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: login_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.login_history_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: login_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.login_history_id_seq OWNED BY public.login_history.id;


--
-- Name: password_reset_audit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.password_reset_audit (
    id integer NOT NULL,
    target_user_id integer,
    target_username character varying(64) NOT NULL,
    actor_user_id integer,
    actor_username character varying(64) NOT NULL,
    actor_role character varying(16) NOT NULL,
    course_id integer,
    ip character varying(64) DEFAULT ''::character varying,
    user_agent character varying(512) DEFAULT ''::character varying,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: password_reset_audit_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.password_reset_audit_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: password_reset_audit_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.password_reset_audit_id_seq OWNED BY public.password_reset_audit.id;


--
-- Name: platform_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_settings (
    key character varying(64) NOT NULL,
    value jsonb NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_by character varying(64)
);


--
-- Name: registration_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.registration_codes (
    id integer NOT NULL,
    code character varying(64) NOT NULL,
    description character varying(256) DEFAULT ''::character varying NOT NULL,
    active boolean DEFAULT true NOT NULL,
    expires_at timestamp without time zone,
    max_uses integer,
    uses integer DEFAULT 0 NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: registration_codes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.registration_codes_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: registration_codes_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.registration_codes_id_seq OWNED BY public.registration_codes.id;


--
-- Name: shared_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shared_files (
    id integer NOT NULL,
    student_id integer NOT NULL,
    course_id integer NOT NULL,
    path character varying(512) NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: shared_files_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.shared_files_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: shared_files_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.shared_files_id_seq OWNED BY public.shared_files.id;


--
-- Name: support_replies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.support_replies (
    id integer NOT NULL,
    ticket_id integer NOT NULL,
    admin_id integer,
    admin_username character varying(64) NOT NULL,
    message text NOT NULL,
    delivery character varying(16) NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT support_replies_delivery_check CHECK (((delivery)::text = ANY ((ARRAY['sent'::character varying, 'failed'::character varying, 'manual'::character varying])::text[])))
);


--
-- Name: support_replies_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.support_replies_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: support_replies_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.support_replies_id_seq OWNED BY public.support_replies.id;


--
-- Name: support_tickets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.support_tickets (
    id integer NOT NULL,
    category character varying(16) NOT NULL,
    name character varying(128) NOT NULL,
    email character varying(254) NOT NULL,
    subject character varying(200) NOT NULL,
    message text NOT NULL,
    status character varying(16) DEFAULT 'abierto'::character varying NOT NULL,
    account_hint character varying(128),
    user_id integer,
    username character varying(64),
    ip character varying(64) DEFAULT ''::character varying NOT NULL,
    user_agent character varying(512) DEFAULT ''::character varying NOT NULL,
    device_id character varying(128),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    resolved_at timestamp without time zone,
    resolved_by_username character varying(64),
    CONSTRAINT support_tickets_category_check CHECK (((category)::text = ANY ((ARRAY['bloqueo'::character varying, 'cuenta'::character varying, 'consulta'::character varying, 'pampero'::character varying, 'visualizador'::character varying, 'otro'::character varying])::text[]))),
    CONSTRAINT support_tickets_status_check CHECK (((status)::text = ANY ((ARRAY['abierto'::character varying, 'resuelto'::character varying])::text[])))
);


--
-- Name: support_tickets_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.support_tickets_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: support_tickets_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.support_tickets_id_seq OWNED BY public.support_tickets.id;


--
-- Name: user_apps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_apps (
    user_id integer NOT NULL,
    app character varying(32) NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    access_code_id integer
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id integer NOT NULL,
    username character varying(64) NOT NULL,
    email character varying(128) NOT NULL,
    password_hash character varying(256) NOT NULL,
    salt character varying(64) NOT NULL,
    role character varying(16) DEFAULT 'student'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    registration_code_id integer,
    email_verified boolean DEFAULT true NOT NULL
);


--
-- Name: users_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.users_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: users_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.users_id_seq OWNED BY public.users.id;


--
-- Name: access_blocks id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_blocks ALTER COLUMN id SET DEFAULT nextval('public.access_blocks_id_seq'::regclass);


--
-- Name: action_logs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.action_logs ALTER COLUMN id SET DEFAULT nextval('public.action_logs_id_seq'::regclass);


--
-- Name: app_access_codes id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_access_codes ALTER COLUMN id SET DEFAULT nextval('public.app_access_codes_id_seq'::regclass);


--
-- Name: app_activity_logs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_activity_logs ALTER COLUMN id SET DEFAULT nextval('public.app_activity_logs_id_seq'::regclass);


--
-- Name: course_codes id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.course_codes ALTER COLUMN id SET DEFAULT nextval('public.course_codes_id_seq'::regclass);


--
-- Name: courses id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.courses ALTER COLUMN id SET DEFAULT nextval('public.courses_id_seq'::regclass);


--
-- Name: email_tokens id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_tokens ALTER COLUMN id SET DEFAULT nextval('public.email_tokens_id_seq'::regclass);


--
-- Name: execution_logs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_logs ALTER COLUMN id SET DEFAULT nextval('public.execution_logs_id_seq'::regclass);


--
-- Name: files id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.files ALTER COLUMN id SET DEFAULT nextval('public.files_id_seq'::regclass);


--
-- Name: guest_codes id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guest_codes ALTER COLUMN id SET DEFAULT nextval('public.guest_codes_id_seq'::regclass);


--
-- Name: guest_device_claims id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guest_device_claims ALTER COLUMN id SET DEFAULT nextval('public.guest_device_claims_id_seq'::regclass);


--
-- Name: login_history id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_history ALTER COLUMN id SET DEFAULT nextval('public.login_history_id_seq'::regclass);


--
-- Name: password_reset_audit id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_audit ALTER COLUMN id SET DEFAULT nextval('public.password_reset_audit_id_seq'::regclass);


--
-- Name: registration_codes id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.registration_codes ALTER COLUMN id SET DEFAULT nextval('public.registration_codes_id_seq'::regclass);


--
-- Name: shared_files id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shared_files ALTER COLUMN id SET DEFAULT nextval('public.shared_files_id_seq'::regclass);


--
-- Name: support_replies id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_replies ALTER COLUMN id SET DEFAULT nextval('public.support_replies_id_seq'::regclass);


--
-- Name: support_tickets id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_tickets ALTER COLUMN id SET DEFAULT nextval('public.support_tickets_id_seq'::regclass);


--
-- Name: users id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('public.users_id_seq'::regclass);


--
-- Name: access_blocks access_blocks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_blocks
    ADD CONSTRAINT access_blocks_pkey PRIMARY KEY (id);


--
-- Name: action_logs action_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.action_logs
    ADD CONSTRAINT action_logs_pkey PRIMARY KEY (id);


--
-- Name: app_access_codes app_access_codes_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_access_codes
    ADD CONSTRAINT app_access_codes_code_key UNIQUE (code);


--
-- Name: app_access_codes app_access_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_access_codes
    ADD CONSTRAINT app_access_codes_pkey PRIMARY KEY (id);


--
-- Name: app_activity_logs app_activity_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_activity_logs
    ADD CONSTRAINT app_activity_logs_pkey PRIMARY KEY (id);


--
-- Name: app_admins app_admins_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_admins
    ADD CONSTRAINT app_admins_pkey PRIMARY KEY (app, user_id);


--
-- Name: app_guest_usage app_guest_usage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_guest_usage
    ADD CONSTRAINT app_guest_usage_pkey PRIMARY KEY (app, guest_code, device_id);


--
-- Name: course_codes course_codes_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.course_codes
    ADD CONSTRAINT course_codes_code_key UNIQUE (code);


--
-- Name: course_codes course_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.course_codes
    ADD CONSTRAINT course_codes_pkey PRIMARY KEY (id);


--
-- Name: course_students course_students_course_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.course_students
    ADD CONSTRAINT course_students_course_id_user_id_key UNIQUE (course_id, user_id);


--
-- Name: course_teachers course_teachers_course_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.course_teachers
    ADD CONSTRAINT course_teachers_course_id_user_id_key UNIQUE (course_id, user_id);


--
-- Name: courses courses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.courses
    ADD CONSTRAINT courses_pkey PRIMARY KEY (id);


--
-- Name: courses courses_short_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.courses
    ADD CONSTRAINT courses_short_name_key UNIQUE (short_name);


--
-- Name: dbmate_migrations dbmate_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dbmate_migrations
    ADD CONSTRAINT dbmate_migrations_pkey PRIMARY KEY (version);


--
-- Name: email_tokens email_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_tokens
    ADD CONSTRAINT email_tokens_pkey PRIMARY KEY (id);


--
-- Name: email_tokens email_tokens_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_tokens
    ADD CONSTRAINT email_tokens_token_hash_key UNIQUE (token_hash);


--
-- Name: execution_logs execution_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_logs
    ADD CONSTRAINT execution_logs_pkey PRIMARY KEY (id);


--
-- Name: files files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.files
    ADD CONSTRAINT files_pkey PRIMARY KEY (id);


--
-- Name: files files_user_id_path_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.files
    ADD CONSTRAINT files_user_id_path_key UNIQUE (user_id, path);


--
-- Name: guest_codes guest_codes_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guest_codes
    ADD CONSTRAINT guest_codes_code_key UNIQUE (code);


--
-- Name: guest_codes guest_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guest_codes
    ADD CONSTRAINT guest_codes_pkey PRIMARY KEY (id);


--
-- Name: guest_device_claims guest_device_claims_guest_code_id_device_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guest_device_claims
    ADD CONSTRAINT guest_device_claims_guest_code_id_device_id_key UNIQUE (guest_code_id, device_id);


--
-- Name: guest_device_claims guest_device_claims_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guest_device_claims
    ADD CONSTRAINT guest_device_claims_pkey PRIMARY KEY (id);


--
-- Name: login_history login_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_history
    ADD CONSTRAINT login_history_pkey PRIMARY KEY (id);


--
-- Name: password_reset_audit password_reset_audit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_audit
    ADD CONSTRAINT password_reset_audit_pkey PRIMARY KEY (id);


--
-- Name: platform_settings platform_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_settings
    ADD CONSTRAINT platform_settings_pkey PRIMARY KEY (key);


--
-- Name: registration_codes registration_codes_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.registration_codes
    ADD CONSTRAINT registration_codes_code_key UNIQUE (code);


--
-- Name: registration_codes registration_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.registration_codes
    ADD CONSTRAINT registration_codes_pkey PRIMARY KEY (id);


--
-- Name: shared_files shared_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shared_files
    ADD CONSTRAINT shared_files_pkey PRIMARY KEY (id);


--
-- Name: shared_files shared_files_student_path_course_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shared_files
    ADD CONSTRAINT shared_files_student_path_course_key UNIQUE (student_id, path, course_id);


--
-- Name: support_replies support_replies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_replies
    ADD CONSTRAINT support_replies_pkey PRIMARY KEY (id);


--
-- Name: support_tickets support_tickets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_tickets
    ADD CONSTRAINT support_tickets_pkey PRIMARY KEY (id);


--
-- Name: user_apps user_apps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_apps
    ADD CONSTRAINT user_apps_pkey PRIMARY KEY (user_id, app);


--
-- Name: users users_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: users users_username_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_username_key UNIQUE (username);


--
-- Name: app_access_codes_app_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX app_access_codes_app_idx ON public.app_access_codes USING btree (app);


--
-- Name: course_codes_course_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX course_codes_course_idx ON public.course_codes USING btree (course_id);


--
-- Name: idx_access_blocks_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_access_blocks_created ON public.access_blocks USING btree (created_at);


--
-- Name: idx_access_blocks_lookup; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_access_blocks_lookup ON public.access_blocks USING btree (kind, value) WHERE (revoked_at IS NULL);


--
-- Name: idx_action_logs_action; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_action_logs_action ON public.action_logs USING btree (action, created_at);


--
-- Name: idx_action_logs_actor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_action_logs_actor ON public.action_logs USING btree (actor_user_id, created_at);


--
-- Name: idx_action_logs_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_action_logs_created ON public.action_logs USING btree (created_at);


--
-- Name: idx_app_activity_app_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_app_activity_app_created ON public.app_activity_logs USING btree (app, created_at);


--
-- Name: idx_app_activity_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_app_activity_user ON public.app_activity_logs USING btree (app, user_id, created_at);


--
-- Name: idx_course_students_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_course_students_user ON public.course_students USING btree (user_id);


--
-- Name: idx_course_teachers_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_course_teachers_user ON public.course_teachers USING btree (user_id);


--
-- Name: idx_email_tokens_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_tokens_user ON public.email_tokens USING btree (user_id, purpose, created_at);


--
-- Name: idx_exec_logs_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_exec_logs_created ON public.execution_logs USING btree (created_at);


--
-- Name: idx_exec_logs_device; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_exec_logs_device ON public.execution_logs USING btree (device_id);


--
-- Name: idx_exec_logs_role; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_exec_logs_role ON public.execution_logs USING btree (role, created_at);


--
-- Name: idx_exec_logs_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_exec_logs_user ON public.execution_logs USING btree (user_id, created_at);


--
-- Name: idx_login_history_ip; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_login_history_ip ON public.login_history USING btree (ip, login_at);


--
-- Name: idx_login_history_login_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_login_history_login_at ON public.login_history USING btree (login_at);


--
-- Name: idx_login_history_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_login_history_user ON public.login_history USING btree (user_id, login_at);


--
-- Name: idx_login_history_username; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_login_history_username ON public.login_history USING btree (username, login_at);


--
-- Name: idx_password_reset_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_password_reset_target ON public.password_reset_audit USING btree (target_user_id, created_at);


--
-- Name: idx_shared_files_course; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_shared_files_course ON public.shared_files USING btree (course_id);


--
-- Name: idx_support_replies_ticket; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_support_replies_ticket ON public.support_replies USING btree (ticket_id, created_at);


--
-- Name: idx_support_tickets_ip; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_support_tickets_ip ON public.support_tickets USING btree (ip, created_at);


--
-- Name: idx_support_tickets_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_support_tickets_status ON public.support_tickets USING btree (status, created_at);


--
-- Name: access_blocks access_blocks_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_blocks
    ADD CONSTRAINT access_blocks_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: action_logs action_logs_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.action_logs
    ADD CONSTRAINT action_logs_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: app_activity_logs app_activity_logs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_activity_logs
    ADD CONSTRAINT app_activity_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: app_admins app_admins_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_admins
    ADD CONSTRAINT app_admins_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: course_codes course_codes_course_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.course_codes
    ADD CONSTRAINT course_codes_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.courses(id) ON DELETE CASCADE;


--
-- Name: course_students course_students_course_code_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.course_students
    ADD CONSTRAINT course_students_course_code_id_fkey FOREIGN KEY (course_code_id) REFERENCES public.course_codes(id) ON DELETE SET NULL;


--
-- Name: course_students course_students_course_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.course_students
    ADD CONSTRAINT course_students_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.courses(id) ON DELETE CASCADE;


--
-- Name: course_students course_students_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.course_students
    ADD CONSTRAINT course_students_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: course_teachers course_teachers_course_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.course_teachers
    ADD CONSTRAINT course_teachers_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.courses(id) ON DELETE CASCADE;


--
-- Name: course_teachers course_teachers_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.course_teachers
    ADD CONSTRAINT course_teachers_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: email_tokens email_tokens_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_tokens
    ADD CONSTRAINT email_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: execution_logs execution_logs_guest_code_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_logs
    ADD CONSTRAINT execution_logs_guest_code_id_fkey FOREIGN KEY (guest_code_id) REFERENCES public.guest_codes(id) ON DELETE SET NULL;


--
-- Name: execution_logs execution_logs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_logs
    ADD CONSTRAINT execution_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: files files_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.files
    ADD CONSTRAINT files_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: guest_device_claims guest_device_claims_guest_code_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guest_device_claims
    ADD CONSTRAINT guest_device_claims_guest_code_id_fkey FOREIGN KEY (guest_code_id) REFERENCES public.guest_codes(id) ON DELETE CASCADE;


--
-- Name: guest_device_claims guest_device_claims_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guest_device_claims
    ADD CONSTRAINT guest_device_claims_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: login_history login_history_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_history
    ADD CONSTRAINT login_history_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: password_reset_audit password_reset_audit_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_audit
    ADD CONSTRAINT password_reset_audit_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: password_reset_audit password_reset_audit_course_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_audit
    ADD CONSTRAINT password_reset_audit_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.courses(id) ON DELETE SET NULL;


--
-- Name: password_reset_audit password_reset_audit_target_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_audit
    ADD CONSTRAINT password_reset_audit_target_user_id_fkey FOREIGN KEY (target_user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: shared_files shared_files_course_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shared_files
    ADD CONSTRAINT shared_files_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.courses(id) ON DELETE CASCADE;


--
-- Name: shared_files shared_files_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shared_files
    ADD CONSTRAINT shared_files_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: support_replies support_replies_admin_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_replies
    ADD CONSTRAINT support_replies_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: support_replies support_replies_ticket_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_replies
    ADD CONSTRAINT support_replies_ticket_id_fkey FOREIGN KEY (ticket_id) REFERENCES public.support_tickets(id) ON DELETE CASCADE;


--
-- Name: support_tickets support_tickets_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_tickets
    ADD CONSTRAINT support_tickets_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: user_apps user_apps_access_code_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_apps
    ADD CONSTRAINT user_apps_access_code_id_fkey FOREIGN KEY (access_code_id) REFERENCES public.app_access_codes(id) ON DELETE SET NULL;


--
-- Name: user_apps user_apps_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_apps
    ADD CONSTRAINT user_apps_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: users users_registration_code_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_registration_code_id_fkey FOREIGN KEY (registration_code_id) REFERENCES public.registration_codes(id) ON DELETE SET NULL;


--
-- PostgreSQL database dump complete
--

\unrestrict dbmate


--
-- Dbmate schema migrations
--

INSERT INTO public.dbmate_migrations (version) VALUES
    ('20261121000000'),
    ('20261121200221'),
    ('20261122204626'),
    ('20261124120000'),
    ('20261207150000'),
    ('20261207190000'),
    ('20261207210000'),
    ('20261214120000'),
    ('20261217120000');
