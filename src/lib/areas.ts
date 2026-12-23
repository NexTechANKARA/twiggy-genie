import type { City } from "@/services/rules";

// Picking an area gives us a map point for the ETA without a paid geocoding service.
// shortcut: approximate centre of each area, swap for geocoding if exact addresses matter.
export const AREAS: Record<City, Record<string, [lat: number, lng: number]>> = {
  Bengaluru: {
    "HSR Layout": [12.9116, 77.6389],
    Indiranagar: [12.9784, 77.6408],
    Jayanagar: [12.925, 77.5938],
    Koramangala: [12.9352, 77.6245],
    Malleshwaram: [13.0031, 77.5643],
  },
  Mumbai: {
    "Andheri East": [19.1155, 72.8727],
    "Bandra West": [19.0596, 72.8295],
    Chembur: [19.0522, 72.9005],
    Dadar: [19.0178, 72.8478],
    Powai: [19.1176, 72.906],
  },
  Delhi: {
    "Connaught Place": [28.6315, 77.2167],
    "Hauz Khas": [28.5494, 77.2001],
    "Karol Bagh": [28.6519, 77.1909],
    "Lajpat Nagar": [28.5677, 77.2433],
    "Rajouri Garden": [28.6492, 77.1226],
  },
  Hyderabad: {
    Ameerpet: [17.4375, 78.4483],
    "Banjara Hills": [17.4156, 78.4347],
    Charminar: [17.3616, 78.4747],
    Dilsukhnagar: [17.3688, 78.5247],
    Secunderabad: [17.4399, 78.4983],
  },
  Chennai: {
    Adyar: [13.0067, 80.257],
    "Anna Nagar": [13.085, 80.2101],
    Egmore: [13.0732, 80.2609],
    Mylapore: [13.0339, 80.2707],
    "T. Nagar": [13.0418, 80.2341],
  },
  Pune: {
    Aundh: [18.558, 73.8075],
    Hadapsar: [18.5089, 73.926],
    Kothrud: [18.5074, 73.8077],
    Shivajinagar: [18.5308, 73.8475],
    "Viman Nagar": [18.5679, 73.9143],
  },
};
