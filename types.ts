
export enum Screen {
    Home,
    Driver,
    Passenger,
    Admin,
    Network,
    Login,
    Register,
    Server
}

export interface GlobalConfig {
    baseFare: number;
    perKm: number;
    stopFee: number;
    waitingFeePerMin: number; // Valor por minuto de espera
    waitingGracePeriod: number; // Tempo de carência em minutos
}

export interface User {
    id: number;
    name: string;
    phone: string;
    password: string;
    role: 'driver' | 'passenger';
    ip?: string;
    isOnline?: boolean;
    isAvailable?: boolean;
    location?: { lat: number, lon: number };
    vipCode?: string; // Código único do motorista
    rating?: number; // Média de avaliação (0-5)
    totalRatings?: number; // Contagem total de avaliações
    pricing?: Pricing; // Precificação específica do motorista (VIP)
    vehicle?: Vehicle;
}

export interface RideEstimate {
    distance: number;
    time: number;
    price: number;
    total: number;
    pickupCoords: { lat: number, lon: number };
    destinationCoords: { lat: number, lon: number };
    routeWaypoints: { lat: number, lon: number }[];
    stopsCount?: number;
    stopsCoords?: { lat: number, lon: number }[]; // Coordenadas das paradas
}

export interface RideRequest {
    id: number;
    passengerId: number;
    passengerName: string;
    passengerPhone?: string;
    pickup: string;
    destination: string;
    stops?: string[]; // Array of stop addresses
    estimate: RideEstimate;
    pickupCoords: [number, number];
    destinationCoords: [number, number];
    stopsCoords?: [number, number][]; // Array of stop coordinates
    routeWaypoints: [number, number][];
    passengerIP?: string;
    vipCode?: string; // Código VIP usado na solicitação
    isPremium?: boolean; // Indica se foi uma VIP que virou Premium
    rejectedBy?: { driverId: number; timestamp: number }[]; // Lista de motoristas que recusaram com horário
}

export interface Ride {
    id: number;
    passengerName: string;
    passengerPhone?: string;
    pickup: string;
    destination: string;
    stops?: string[];
    estimate: RideEstimate;
    status: 'waiting_confirmation' | 'accepted' | 'arrived' | 'started' | 'completed' | 'cancelled';
    acceptedAt?: number; // Timestamp when driver accepted
    arrivalTime?: number; // Timestamp quando motorista chegou (para calcular espera)
    startedAt?: number; // Timestamp when trip started
    completedDate?: string;
    pickupCoords: [number, number];
    destinationCoords: [number, number];
    stopsCoords?: [number, number][]; // Array of stop coordinates
    driverName: string;
    driverVehicle: string;
    routeWaypoints: [number, number][];
    passengerRating?: number;
    passengerIP?: string;
    driverIP?: string;
    isVipRide?: boolean;
    isPremium?: boolean;
    waitingFee?: number; // Valor cobrado pela espera
    waitingTime?: number; // Tempo total de espera cobrado em minutos
    
    // Novos campos para controle preciso do timer
    waitingTimeMs?: number; // Tempo acumulado de espera em milissegundos
    isTimerCounting?: boolean; // Se o timer está rodando no momento (dentro dos 20m)
}

export interface Vehicle {
    model: string;
    plate: string;
    color: string;
}

export interface Pricing {
    // Campos legados mantidos para compatibilidade, mas o global agora manda
    baseFare?: number;
    perKm?: number;
    
    // Configuração VIP do Motorista
    vipBaseFare?: number;
    vipPerKm?: number;
    vipStopFee?: number; 
}

export interface DriverProfile {
    name: string;
    vehicle: Vehicle;
    pricing: Pricing;
    ip?: string;
    vipCode?: string;
}

export interface PassengerProfile {
    name: string;
    phone: string;
    ip?: string;
    password?: string; // For guest registration
}

export interface ChatMessage {
    sender: 'driver' | 'passenger';
    text: string;
    timestamp: number;
}
